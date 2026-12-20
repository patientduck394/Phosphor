// Phosphor dialogs: create/join a server, channel editor, server settings (roles, emojis, invites, bans, audit log), profiles, friends, your settings.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, $, api, toast, guard, ico, ib, avatar, blobUrl, srv, myPerm } = A;
  const { S, P } = window.PH;

  // ---------- modal ----------
  // A dialog or settings window with a Save button remembers when something was typed or changed. Then a bar stays pinned at its bottom ("Careful, you have
  // unsaved changes!" with Cancel and Save changes), and the dialog cannot be closed, nor another tab opened, until you press Save or Cancel (like Discord).
  // Panes that save by themselves (the Appearance switches, member actions...) have no Save button, so they never ask.
  const SAVE_WORDS = /^(save|create|send|add|update|apply|share|publish|plan|post)/i;
  function modal(title, body, foot, cls) {
    let dirty = false, saveBtn = null, staticSave = false, warnAt = 0;
    const out = { close: null, el: null, bg: null, redraw: null };
    const bg = h('div', { class: 'modal-bg', onmousedown: (e) => e.target === bg && tryClose() });
    const real = () => { bg.remove(); document.removeEventListener('keydown', esc); document.removeEventListener('ph-saved', onSaved); A.sfx('close'); };
    A.sfx('open');
    const esc = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && [...document.querySelectorAll('.modal-bg')].pop() === bg) tryClose(); };
    document.addEventListener('keydown', esc);
    const bar = h('div', { class: 'dirtybar hide', role: 'alert' }, h('span', { class: 'db-t', text: 'Careful, you have unsaved changes!' }),
      h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => cancel() }),
      h('button', { class: 'btn pri', type: 'button', text: 'Save changes', onclick: () => saveNow() }));
    const m = h('div', { class: 'modal ' + (cls || ''), role: 'dialog', 'aria-label': title }, h('div', { class: 'mh' }, h('h3', { text: title }), ib('x', 'Close', () => tryClose())), h('div', { class: 'mb2' }, body));
    if (foot) m.append(h('div', { class: 'mf' }, foot));
    m.append(bar);
    if (foot) m.insertBefore(bar, m.querySelector('.mf'));
    bg.append(m);
    document.body.append(bg);
    const flash = () => { bar.classList.remove('shake'); void bar.offsetWidth; bar.classList.add('shake'); };
    // asking to leave with something unsaved: with the bar, the bar shakes. With a static Save button, that button shakes, and asking again within 4 seconds throws the changes away.
    const warn = () => {
      if (!staticSave || !saveBtn || !saveBtn.isConnected) { flash(); return false; }
      if (Date.now() - warnAt < 4000) return true;
      warnAt = Date.now();
      saveBtn.classList.remove('shake'); void saveBtn.offsetWidth; saveBtn.classList.add('shake');
      toast('You have unsaved changes. Press Save, or do that again to throw them away.', true);
      return false;
    };
    const clean = () => { dirty = false; saveBtn = null; staticSave = false; warnAt = 0; bar.classList.add('hide'); };
    const tryClose = () => { if (dirty) { if (!warn()) return; clean(); } real(); };
    const cancel = () => { clean(); if (out.redraw) out.redraw(); else real(); };
    const saveNow = () => { if (saveBtn && saveBtn.isConnected) saveBtn.click(); else { const b = findSave(m); if (b) b.click(); } };
    function onSaved(e) { if (dirty && e.detail && (e.detail === saveBtn || m.contains(e.detail) && SAVE_WORDS.test((e.detail.textContent || '').trim()))) clean(); }
    document.addEventListener('ph-saved', onSaved);
    function findSave(from) {
      const scope = (from.closest && from.closest('.pane')) || m;
      const pri = (root) => [...root.querySelectorAll('.btn.pri')].find((x) => SAVE_WORDS.test(x.textContent.trim()) && !x.disabled && !x.closest('.dirtybar'));
      return pri(scope) || pri(m.querySelector('.mf') || document.createElement('div'));
    }
    const mark = (e) => {
      const t = e.target;
      if (!t || !t.closest || t.closest('.dirtybar, .autosave, [data-nodirty]') || (t.type === 'search' || t.type === 'file')) return;
      if (e.type !== 'ph-dirty' && !e.isTrusted) return;
      const sv = findSave(t);
      if (!sv) return;
      saveBtn = sv;
      const foot = m.querySelector('.mf');
      staticSave = !!foot && foot.contains(sv);   // a Save button that is always on screen needs no extra bar
      if (!dirty) { dirty = true; if (!staticSave) bar.classList.remove('hide'); }
    };
    ['input', 'change', 'ph-dirty'].forEach((n) => m.addEventListener(n, mark, true));
    // no moving to another tab (or another role) while something is unsaved
    m.addEventListener('click', (e) => { if (!dirty || e.target.closest('.dirtybar')) return; if (e.target.closest('nav button, [data-leave]')) { if (!warn()) { e.preventDefault(); e.stopPropagation(); } else clean(); } }, true);
    out.close = real; out.el = m; out.bg = bg;
    return out;
  }
  const field = (label, input) => [h('label', { class: 'f', text: label }), input];
  // a theme from Discover goes into your themes (up to 6) and switches on
  function addTheme(c) {
    const cur = A.getThemes();
    if (cur.length >= 6) { toast('You can keep up to 6 themes. Delete one first!', true); return false; }
    const t = A.cleanTheme({ ...c, id: 't' + Math.random().toString(36).slice(2, 9), builtin: 0 });
    const list = [...cur, t].map(({ id, n, c: cc, a, s, m, k, g, tr }) => ({ id, n, c: cc, a, s, m, k, g, tr }));
    S.settings.themes = JSON.stringify(list);
    S.settings.theme = 'custom:' + t.id;
    // remember which Discover theme this came from, so Discover can show how many people are wearing it
    let srcs = {}; try { srcs = JSON.parse(S.settings.theme_srcs || '{}') || {}; } catch (e) { srcs = {}; }
    if (c.src) srcs[t.id] = String(c.src);
    for (const k of Object.keys(srcs)) if (!list.some((x) => x.id === k)) delete srcs[k];
    S.settings.theme_srcs = JSON.stringify(srcs);
    api('PUT', '/api/settings', { themes: S.settings.themes, theme: S.settings.theme, theme_srcs: S.settings.theme_srcs }).catch(() => {});
    A.applyTheme();
    return true;
  }
  const fileToDataUrl = (file, max) => new Promise((res, rej) => {
    if (file.size > max) return rej(new Error('That picture is too big (limit ' + Math.round(max / 1024) + ' KB)!'));
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read that file!'));
    r.readAsDataURL(file);
  });
  // opens the cropper for a picked picture; resolves to a data URL ready to upload (or null when cancelled)
  async function cropped(f, title, max, size, sizes, round) {
    if (f.size > 12 * 1024 * 1024) throw new Error('That picture is too big to open (the limit is 12 MB)!');
    const r = await cropDialog(f, { title, size, sizes, max, round });
    if (!r) return null;
    if (r.original) return fileToDataUrl(f, max);   // an animated GIF kept as it is
    if (r.dataUrl.length * 0.75 > max) throw new Error('That is still too big, pick a smaller size in the cropper (limit ' + Math.round(max / 1024) + ' KB)!');
    return r.dataUrl;
  }
  function imagePick(current, label, max, round, title) {
    let value;
    const img = h('div', { class: 'av lg', style: round ? '' : 'border-radius:16px' });
    const show = (src) => { img.textContent = ''; if (src) img.append(h('img', { src, alt: '' })); else img.textContent = '+'; };
    show(current ? blobUrl(current) : null);
    const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const v = await cropped(f, title || 'Crop your picture', max, 256, [128, 256, 512], round);
        if (v === null) return;
        value = v;
        show(value);
        img.dispatchEvent(new Event('ph-dirty', { bubbles: true }));
      } catch (x) {
        toast(x.message, true);
      }
    } });
    const clear = h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: () => { value = ''; show(null); img.dispatchEvent(new Event('ph-dirty', { bubbles: true })); } });
    return { el: h('div', { style: 'display:flex;gap:12px;align-items:center' }, img, h('div', {}, h('button', { class: 'btn sm', type: 'button', text: label, onclick: () => inp.click() }), ' ', clear, inp)), get value() { return value; } };
  }

  // ---------- add a server: create or join ----------
  function addServer() {
    const name = h('input', { type: 'text', maxlength: 60, placeholder: 'My awesome server' });
    const icon = imagePick(null, 'Pick an icon', 256 * 1024, false, 'Crop the server icon');
    const code = h('input', { type: 'text', placeholder: 'Invite link or code' });
    const mk = h('button', { class: 'btn pri', text: 'Create', onclick: guard(async () => {
      const r = await api('POST', '/api/servers', { name: name.value, icon: icon.value || undefined });
      m.close();
      A.applyBoot(await api('GET', '/api/bootstrap'));
      A.openServer(r.id);
    }) });
    const jn = h('button', { class: 'btn', text: 'Join', onclick: guard(async () => {
      const c = (code.value.match(/[a-fA-F0-9]{8}/) || [])[0];
      if (!c) throw new Error('That does not look like an invite!');
      m.close();
      await A.joinInvite(c);
    }) });
    const m = modal('Add a server', h('div', {}, h('b', { text: 'Create your own' }), ...field('Server name', name), h('div', { style: 'margin-top:10px' }, icon.el), h('div', { style: 'margin:10px 0 18px' }, mk), h('hr', { style: 'border:0;border-top:1px solid var(--line)' }), h('b', { text: 'Have an invite?' }), ...field('Invite', code), h('div', { style: 'margin-top:10px' }, jn)));
    name.focus();
  }

  // ---------- server menu ----------
  function serverMenu(s, anchor) {
    A.menu([
      myPerm(s, P.CREATE_INVITE) ? { label: 'Invite people', run: () => invite(s) } : null,
      { label: 'Server events', run: () => eventsDialog(s) },
      { label: 'Apps (bots)…', run: () => window.PHAPP && window.PHAPP.serverApps(s) },
      myPerm(s, P.MANAGE_SERVER) || myPerm(s, P.MANAGE_ROLES) || myPerm(s, P.MANAGE_EMOJIS) || myPerm(s, P.BAN) || myPerm(s, P.VIEW_AUDIT) || (window.PHM && window.PHM.isMod(s)) ? { label: 'Server settings', run: () => serverSettings(s) } : null,
      myPerm(s, P.MANAGE_CHANNELS) ? { label: 'Create channel', run: () => channelEditor(s, null, 'Text channels') } : null,
      myPerm(s, P.MANAGE_EMOJIS) ? { label: 'Add custom emoji', run: () => serverSettings(s, 'emojis') } : null,
      '-',
      { label: 'Mark server as read', run: () => markServerRead(s) },
      { label: A.isMuted('server', s.id) ? 'Unmute server' : 'Mute server', run: () => toggleMute('server', s.id) },
      myPerm(s, P.CHANGE_NICK) ? { label: 'Change my nickname', run: () => nickDialog(s) } : null,
      s.owner_id !== S.me.id ? { label: 'Report server', run: () => window.PHM.report('server', s.id, { label: s.name }) } : null,
      s.owner_id !== S.me.id ? { label: 'Leave server', red: true, run: () => confirm('Leave ' + s.name + '?') && guard(async () => { await api('POST', '/api/servers/' + s.id + '/leave'); })() } : null,
    ], anchor);
  }
  async function toggleMute(kind, id) {
    const key = kind + ':' + id;
    const on = !S.muted.has(key);
    await api('PUT', '/api/mute', { kind, id, on });
    if (on) S.muted.add(key);
    else S.muted.delete(key);
    A.renderRail();
    A.renderSide();
  }
  // right-click a member: tick the roles they should have
  function memberMenu(s, mem, e) {
    const myTop = s.my.owner || S.admin || S.mod ? 1e9 : Math.max(-1, ...s.roles.filter((x) => (s.my.role_ids || []).includes(x.id)).map((x) => x.position));
    const items = [{ label: 'Add ' + (mem.nick || mem.display) + ' to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'user', mem.id) }, '-', { header: 'Roles for ' + (mem.nick || mem.display) }];
    for (const r of s.roles.filter((x) => !x.is_default)) {
      const has = mem.role_ids.includes(r.id);
      const can = s.my.owner || S.admin || S.mod || r.position < myTop;
      items.push({ label: r.name, checked: has, disabled: !can, run: guard(async () => { const res = await api(has ? 'DELETE' : 'PUT', '/api/servers/' + s.id + '/members/' + mem.id + '/roles/' + r.id); mem.role_ids = res.role_ids; if (A.renderMembers) A.renderMembers(); }) });
    }
    if (items.length === 1) items.push({ label: 'This server has no roles yet', disabled: true });
    A.menu(items, null, { x: e.clientX, y: e.clientY });
  }
  function nickDialog(s) {
    const mem = (S.members[s.id] || []).find((x) => x.id === S.me.id);
    const inp = h('input', { type: 'text', maxlength: 32, value: mem ? mem.nick : '' });
    const m = modal('Nickname in ' + s.name, h('div', {}, ...field('Nickname', inp)), h('button', { class: 'btn pri', text: 'Save', onclick: guard(async () => {
      await api('PATCH', '/api/servers/' + s.id + '/members/' + S.me.id, { nick: inp.value });
      m.close();
    }) }));
  }
  async function invite(s) {
    const r = await api('POST', '/api/servers/' + s.id + '/invites', {}).catch((e) => toast(e.message, true));
    if (!r) return;
    const link = location.origin + '/invite/' + r.code;
    const inp = h('input', { type: 'text', value: link, readonly: true, onfocus: (e) => e.target.select() });
    // friends: one click each sends them the invite (it shows up in their DM as a card); invite as many as you like
    const frs = h('div', { class: 'invf' });
    const friends = S.friends.filter((f) => f.state === 'friends');
    const find = h('input', { type: 'text', placeholder: 'Find a friend...', oninput: () => { const q = find.value.trim().toLowerCase(); frs.querySelectorAll('.lrow').forEach((r) => { r.style.display = !q || r.dataset.q.includes(q) ? '' : 'none'; }); } });
    if (!friends.length) frs.append(h('div', { class: 'muted', text: 'No friends yet. Add some from the Friends page, then invite them here!' }));
    const already = new Set((S.members[s.id] || []).map((x) => x.id));
    friends.forEach((f) => {
      const inServer = already.has(f.user.id);
      const b = h('button', { class: 'btn pri sm', text: inServer ? 'In server' : 'Invite', disabled: inServer });
      if (!inServer) b.onclick = async () => {
        b.disabled = true; b.textContent = 'Sending...';
        try {
          const r = await api('POST', '/api/dms', { user: f.user.id });
          if (!S.dms.some((c) => c.id === r.channel.id)) S.dms.unshift(r.channel);
          await api('POST', '/api/channels/' + r.channel.id + '/messages', { content: link });
          b.textContent = 'Invited ✓'; b.classList.remove('pri');
        } catch (e) { b.disabled = false; b.textContent = 'Invite'; toast(e.message, true); }
      };
      frs.append(h('div', { class: 'lrow', 'data-q': (f.user.display + ' ' + f.user.username).toLowerCase() }, A.avatar(f.user, 'sm', S.status[f.user.id] || 'offline'), h('div', { class: 'g' }, h('b', { text: f.user.display }), h('div', { class: 'muted', text: '@' + f.user.username })), b));
    });
    modal('Invite people to ' + s.name, h('div', {}, h('b', { text: 'Invite friends' }), friends.length > 6 ? find : '', frs, h('div', { class: 'muted', style: 'margin-top:12px', text: 'Or send this link yourself. It works for 7 days.' }), ...field('Invite link', inp), h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn pri', text: 'Copy link', onclick: () => navigator.clipboard.writeText(link).then(() => toast('Copied!'), () => { inp.select(); toast('Press Ctrl+C to copy!'); }) }))));
  }

  // ---------- channels ----------
  function channelEditor(s, ch, category) {
    const name = h('input', { type: 'text', maxlength: 60, value: ch ? ch.name : '', placeholder: 'new-channel' });
    const topic = h('input', { type: 'text', maxlength: 200, value: ch ? ch.topic : '' });
    // the channel icon: an emoji (the emoji picker) or one of the Vadivam icons; empty means the default for its type
    let iconVal = ch && ch.icon ? ch.icon : '';
    const iconShow = h('span', { class: 'ch-ico-now' });
    const iconGrid = h('div', { class: 'ch-ico-grid' });
    const iconBox = h('div', { class: 'hide' });
    const iconQ = h('input', { type: 'search', placeholder: 'Search every Vadivam icon...', class: 'ch-ico-q' });
    const iconCount = h('div', { class: 'muted', style: 'font-size:12px;margin:2px 0 6px' });
    const drawIcon = () => { iconShow.textContent = ''; iconShow.append(window.PHA.chIco({ icon: iconVal, type: ch ? ch.type : 'text' })); iconGrid.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === iconVal)); };
    // every Vadivam icon (vadivam-all.js) plus the few extra ones the app has; the buttons are made the first time the grid opens
    let iconBuilt = false;
    const buildIcons = () => {
      if (iconBuilt) return; iconBuilt = true;
      const names = [...new Set([...Object.keys(window.PHV_ALL || {}), ...Object.keys(window.PHV || {})])].sort();
      for (const k of names) iconGrid.append(h('button', { type: 'button', class: 'ib', title: k.replace(/^r_/, '').replace(/[_-]/g, ' '), 'data-v': 'v:' + k, 'data-n': k.replace(/^r_/, '').replace(/[_-]/g, ' '), onclick: () => { iconVal = 'v:' + k; drawIcon(); } }, ico(k)));
      filterIcons(); drawIcon();
    };
    const filterIcons = () => {
      const q = iconQ.value.trim().toLowerCase().replace(/[-_]/g, ' '); let n = 0;
      iconGrid.querySelectorAll('button').forEach((b) => { const show = !q || b.dataset.n.includes(q); b.classList.toggle('hide', !show); if (show) n++; });
      iconCount.textContent = n + ' icon' + (n === 1 ? '' : 's') + (q ? ' match' : '');
    };
    iconQ.addEventListener('input', filterIcons);
    const iconRow = h('div', { class: 'ch-ico-row' }, iconShow,
      h('button', { type: 'button', class: 'btn sm', text: 'Emoji…', onclick: (e) => window.PHA.picker(e.currentTarget, (em) => { if (!String(em).startsWith('c:')) { iconVal = em; drawIcon(); } else toast('Pick a normal emoji for a channel icon!'); }) }),
      h('button', { type: 'button', class: 'btn sm', text: 'Icons', onclick: () => { buildIcons(); iconBox.classList.toggle('hide'); if (!iconBox.classList.contains('hide')) iconQ.focus(); } }),
      h('button', { type: 'button', class: 'btn sm', text: 'Default', onclick: () => { iconVal = ''; drawIcon(); } }));
    drawIcon();
    // the Category box is a dropdown of this server's categories (the + beside a category fills it in), with a way to start a new one
    const cats = [...new Set(s.channels.filter((c) => c.type !== 'thread' && c.category).map((c) => c.category))];
    const want = ch ? ch.category : category || (cats[0] || 'Text channels');
    if (want && !cats.includes(want)) cats.push(want);
    const catSel = h('select', {}, ...cats.map((c) => h('option', { value: c, text: c })), h('option', { value: '__new', text: 'New category...' }));
    catSel.value = want;
    const catNew = h('input', { type: 'text', maxlength: 40, placeholder: 'Name of the new category', class: 'hide' });
    catSel.onchange = () => { catNew.classList.toggle('hide', catSel.value !== '__new'); if (catSel.value === '__new') catNew.focus(); };
    const cat = { get value() { return catSel.value === '__new' ? catNew.value.trim() || 'Text channels' : catSel.value; } };
    const type = h('select', {}, h('option', { value: 'text', text: 'Text channel' }), h('option', { value: 'announcement', text: 'Announcement channel (only moderators post)' }), h('option', { value: 'voice', text: 'Voice channel' }), h('option', { value: 'forum', text: 'Forum channel (posts with replies)' }), h('option', { value: 'gallery', text: 'Gallery channel (a grid of pictures)' }), h('option', { value: 'whiteboard', text: 'Whiteboard channel (Stickies)' }));
    type.value = ch ? ch.type : 'text';
    // a Whiteboard channel has a size: small, medium or large (how much room there is to put things)
    const boardSize = h('select', {}, ...[['small', 'Small (2400 × 1500)'], ['medium', 'Medium (4000 × 2500)'], ['large', 'Large (6400 × 4000)']].map(([v, l]) => h('option', { value: v, text: l })));
    boardSize.value = (ch && ch.board_size) || 'medium';
    const boardRow = h('div', {}, ...field('Whiteboard size', boardSize), h('div', { class: 'muted', style: 'font-size:12px;margin-top:-4px', text: 'The whole board is the same on every screen. People pan and zoom around it.' }));
    boardRow.classList.toggle('hide', type.value !== 'whiteboard');
    type.addEventListener('change', () => boardRow.classList.toggle('hide', type.value !== 'whiteboard'));
    if (ch) type.disabled = ['voice', 'thread', 'forum', 'gallery', 'whiteboard'].includes(ch.type);
    const slow = h('select', {}, ...[[0, 'Off'], [5, '5 seconds'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes'], [3600, '1 hour']].map(([v, l]) => h('option', { value: v, text: l })));
    slow.value = ch ? ch.slowmode : 0;
    const roles = s.roles.filter((r) => !r.is_default);
    const priv = h('input', { type: 'checkbox', style: 'width:auto', checked: !!(ch && ch.roles) });
    const picked = new Set((ch && ch.roles) || []);
    const pickedU = new Set((ch && ch.users) || []);
    // who can see a private channel: some roles, and people picked by name (admins and the owner always can)
    const rbox = h('div', { class: 'acc-roles' });
    for (const r of roles) rbox.append(h('label', { class: 'perm' }, h('input', { type: 'checkbox', checked: picked.has(r.id), onchange: (e) => (e.target.checked ? picked.add(r.id) : picked.delete(r.id)) }), h('span', { style: r.color ? 'color:' + r.color : '', text: r.name })));
    if (!roles.length) rbox.append(h('div', { class: 'muted', style: 'font-size:13px', text: 'This server has no roles yet, so pick people below.' }));
    const people = peoplePicker(s, pickedU);
    const access = h('div', { class: 'acc' }, h('label', { class: 'f', text: 'Roles who can see it' }), rbox, h('label', { class: 'f', text: 'People who can see it' }), people);
    access.classList.toggle('hide', !(ch && ch.roles));
    const hooks = h('div');
    if (ch && ch.type !== 'voice' && ch.type !== 'thread' && myPerm(s, P.MANAGE_SERVER)) {
      const drawHooks = async () => {
        hooks.textContent = '';
        hooks.append(h('label', { class: 'f', text: 'Webhooks' }), h('div', { class: 'muted', style: 'font-size:13px', text: 'A webhook is an address other programs can post messages to this channel with. Send JSON like {"content": "Hello"}.' }));
        const r = await api('GET', '/api/channels/' + ch.id + '/webhooks').catch(() => null);
        for (const w of (r && r.webhooks) || []) hooks.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: w.name }), h('div', { class: 'muted', style: 'font-size:12px;word-break:break-all', text: w.url })), h('button', { class: 'btn sm', text: 'Copy', onclick: () => navigator.clipboard.writeText(w.url).then(() => toast('Copied!')) }), h('button', { class: 'btn sm dng', text: 'Delete', onclick: guard(async () => { await api('DELETE', '/api/webhooks/' + w.id); drawHooks(); }) })));
        const nm = h('input', { type: 'text', maxlength: 32, placeholder: 'Webhook name', style: 'max-width:220px' });
        hooks.append(h('div', { style: 'display:flex;gap:8px;margin-top:8px' }, nm, h('button', { class: 'btn sm', text: 'Create webhook', onclick: guard(async () => { await api('POST', '/api/channels/' + ch.id + '/webhooks', { name: nm.value }); drawHooks(); }) })));
      };
      drawHooks();
    }
    const feet = h('div', { style: 'display:flex;gap:8px;justify-content:flex-end;width:100%' });
    let step = 1;
    let m = null;   // the dialog: the Save button closes it, and Save is pressed long after both branches below made it
    const go = guard(async () => {
      const body = { name: name.value, topic: topic.value, icon: iconVal, category: cat.value, type: type.value === 'voice' && ch && ch.type !== 'voice' ? 'text' : type.value, slowmode: Number(slow.value), board_size: type.value === 'whiteboard' ? boardSize.value : undefined, private: priv.checked, roles: priv.checked ? [...picked] : [], users: priv.checked ? [...pickedU] : [] };
      await api(ch ? 'PATCH' : 'POST', ch ? '/api/channels/' + ch.id : '/api/servers/' + s.id + '/channels', body);
      m.close();
    });
    // a new private channel is made in two steps: the details, then who can see it (Next, then Create)
    const draw = () => {
      feet.textContent = '';
      if (ch) feet.append(h('button', { class: 'btn dng', style: 'margin-right:auto', text: 'Delete', onclick: () => confirm('Delete #' + ch.name + ' and all its messages?') && guard(async () => { await api('DELETE', '/api/channels/' + ch.id); m.close(); })() }));
      if (!ch && step === 2) feet.append(h('button', { class: 'btn', text: 'Back', onclick: () => { step = 1; draw(); } }));
      feet.append(h('button', { class: 'btn pri', text: ch ? 'Save' : !ch && priv.checked && step === 1 ? 'Next' : 'Create', onclick: () => {
        if (!ch && priv.checked && step === 1) {
          if (!name.value.trim()) return toast('Give the channel a name first!', true);
          step = 2; draw(); return;
        }
        go();
      } }));
      page1.classList.toggle('hide', step === 2);
      page2.classList.toggle('hide', step !== 2);
      // when editing, the roles and people sit under the Private box; when creating they are step 2
      if (ch) access.classList.toggle('hide', !priv.checked);
      else if (step === 2) page2.append(access), access.classList.remove('hide');
    };
    priv.onchange = () => { if (ch) access.classList.toggle('hide', !priv.checked); draw(); };
    const privLabel = h('label', { class: 'perm', style: 'margin-top:12px' }, priv, h('span', { text: 'Private channel (only chosen roles and people can see it)' }));
    const page1 = h('div', {}, ...field('Name', name), ...field('Topic', topic), ...field('Icon', iconRow), (iconBox.append(iconQ, iconCount, iconGrid), iconBox), ...field('Category', catSel), catNew, ...field('Type', type), boardRow, ...field('Slow mode', slow), privLabel, ...(ch ? [access] : []), hooks);
    const page2 = h('div', { class: 'hide' }, h('div', { class: 'muted', style: 'margin:0 0 10px', text: 'Pick who can see this channel. Admins and the server owner always can.' }));
    if (ch) {
      // editing: a settings-style page (a list of sections on the left, like server settings) instead of the add-a-channel form
      const hasHooks = ch.type !== 'voice' && ch.type !== 'thread' && myPerm(s, P.MANAGE_SERVER);
      const panes = {
        overview: h('div', {}, h('h4', { text: 'Overview' }), ...field('Name', name), ...field('Topic', topic), ...field('Icon', iconRow), (iconBox.append(iconQ, iconCount, iconGrid), iconBox), ...field('Category', catSel), catNew, ...field('Type', type), boardRow, ...field('Slow mode', slow)),
        access: h('div', {}, h('h4', { text: 'Who can see it' }), h('div', { class: 'muted', style: 'margin-bottom:6px', text: 'A private channel can only be seen by the roles and people you pick. Admins and the server owner always can.' }), privLabel, access),
        perms: permsPane(s, 'channel', String(ch.id), ch.type, 'this channel'),
        hooks: h('div', {}, h('h4', { text: 'Integrations' }), hooks),
      };
      const tabs2 = [['overview', 'Overview'], ['access', 'Access'], ['perms', 'Permissions'], ...(hasHooks ? [['hooks', 'Integrations']] : [])];
      let cur = 'overview';
      const nav = h('nav'), pane = h('div', { class: 'pane' });
      const redraw = () => {
        nav.textContent = '';
        for (const [k, l] of tabs2) nav.append(h('button', { class: cur === k ? 'on' : '', text: l, onclick: () => { cur = k; redraw(); } }));
        nav.append(h('button', { style: 'color:var(--danger);margin-top:12px', text: 'Delete channel', onclick: () => confirm('Delete #' + ch.name + ' and all its messages?') && guard(async () => { await api('DELETE', '/api/channels/' + ch.id); m.close(); })() }));
        pane.textContent = ''; pane.append(panes[cur]);
        feet.classList.toggle('hide', cur === 'perms' || cur === 'hooks');   // permissions save themselves as you click
      };
      priv.onchange = () => access.classList.toggle('hide', !priv.checked);
      feet.append(h('button', { class: 'btn pri', text: 'Save changes', onclick: () => go() }));
      m = modal('#' + ch.name, h('div', { class: 'sgrid' }, nav, pane), feet, 'wide');
      m.el.querySelector('.mb2').style.cssText = 'padding:0;display:flex;flex-direction:column;flex:1;min-height:0';
      redraw();
      return m;
    }
    m = modal(ch ? 'Edit #' + ch.name : 'Create a channel', h('div', {}, page1, page2), feet);
    draw();
  }
  // allow or deny some powers for a role (or one person) in one channel, or in every channel of a category; every click is saved at once
  const OV_PERMS = () => [[P.SEND, 'Send messages', 'Write in the channel (and start posts, threads and polls)'], [P.ATTACH, 'Attach files', 'Add pictures and files to messages and posts'], [P.REACT, 'Add reactions', 'React to messages with emojis'], [P.MENTION_EVERYONE, 'Mention @everyone and @here', 'Notify the whole channel'], [P.CONNECT, 'Join voice', 'Join voice channels']];
  function permsPane(s, scope, ref, chType, where) {
    const wrap = h('div', {});
    let rows = [];
    let target = { type: 'role', id: (s.roles.find((r) => r.is_default) || s.roles[0] || {}).id };
    const people = () => (S.members[s.id] || []);
    const nameOf = (t) => t.type === 'role' ? ((s.roles.find((r) => r.id === t.id) || {}).is_default ? '@everyone' : (s.roles.find((r) => r.id === t.id) || { name: 'a role' }).name) : ((people().find((u) => u.id === t.id) || {}).nick || (people().find((u) => u.id === t.id) || {}).display || 'person ' + t.id);
    const rowOf = (t) => rows.find((r) => r.target_type === t.type && r.target_id === t.id) || { allow: 0, deny: 0 };
    const save = guard(async (allow, deny) => {
      await api('PUT', '/api/servers/' + s.id + '/overwrites', { scope, ref, target_type: target.type, target_id: target.id, allow, deny });
      rows = rows.filter((r) => !(r.target_type === target.type && r.target_id === target.id));
      if (allow || deny) rows.push({ target_type: target.type, target_id: target.id, allow, deny });
      draw();
    });
    const draw = () => {
      wrap.textContent = '';
      wrap.append(h('h4', { text: 'Permissions' }), h('div', { class: 'muted', style: 'margin-bottom:10px', text: 'Allow or deny powers for a role or a person in ' + where + '. Gray means "no change": they get whatever their roles give them. ' + (scope === 'category' ? 'Every channel in the category follows this unless the channel sets its own.' : 'This is stronger than the category it sits in.') }));
      const sel = h('select', { 'aria-label': 'Who this is for' });
      for (const r of s.roles) sel.append(h('option', { value: 'role:' + r.id, text: (r.is_default ? '@everyone' : r.name) + (rows.some((x) => x.target_type === 'role' && x.target_id === r.id) ? '  •' : '') }));
      for (const r of rows.filter((x) => x.target_type === 'member')) sel.append(h('option', { value: 'member:' + r.target_id, text: '👤 ' + nameOf({ type: 'member', id: r.target_id }) + '  •' }));
      if (target.type === 'member' && !rows.some((x) => x.target_type === 'member' && x.target_id === target.id)) sel.append(h('option', { value: 'member:' + target.id, text: '👤 ' + nameOf(target) }));
      sel.value = target.type + ':' + target.id;
      sel.onchange = () => { const [t, i] = sel.value.split(':'); target = { type: t, id: Number(i) }; draw(); };
      const pick = h('select', { 'aria-label': 'Add a person' }, h('option', { value: '', text: 'Add a person…' }), ...people().filter((u) => u.id !== S.me.id).map((u) => h('option', { value: u.id, text: u.nick || u.display || u.username })));
      pick.onchange = () => { if (pick.value) { target = { type: 'member', id: Number(pick.value) }; draw(); } };
      wrap.append(h('div', { class: 'ov-who' }, h('label', { class: 'f', text: 'Who' }), sel, pick));
      const cur = rowOf(target);
      for (const [bit, label, hint] of OV_PERMS()) {
        if (bit === P.CONNECT && scope === 'channel' && chType && chType !== 'voice') continue;
        const state = cur.allow & bit ? 'allow' : cur.deny & bit ? 'deny' : 'none';
        const set = (st) => save((cur.allow & ~bit) | (st === 'allow' ? bit : 0), (cur.deny & ~bit) | (st === 'deny' ? bit : 0));
        wrap.append(h('div', { class: 'ov-row' }, h('div', { class: 'g' }, h('b', { text: label }), h('div', { class: 'muted', text: hint })),
          h('div', { class: 'ov-tri', role: 'group', 'aria-label': label }, h('button', { type: 'button', class: 'deny' + (state === 'deny' ? ' on' : ''), title: 'Deny', 'aria-label': 'Deny', onclick: () => set('deny') }, ico('x')), h('button', { type: 'button', class: 'none' + (state === 'none' ? ' on' : ''), title: 'No change', 'aria-label': 'No change', onclick: () => set('none') }, ico('minus')), h('button', { type: 'button', class: 'allow' + (state === 'allow' ? ' on' : ''), title: 'Allow', 'aria-label': 'Allow', onclick: () => set('allow') }, ico('check')))));
      }
      wrap.append(h('div', { class: 'muted', style: 'margin-top:10px;font-size:12px', text: 'Admins and the server owner are never limited by these.' }));
    };
    (async () => {
      try { if (!S.members[s.id]) await A.loadMembers(s.id); } catch (e) { /* people load later */ }
      try { rows = (await api('GET', '/api/servers/' + s.id + '/overwrites?scope=' + scope + '&ref=' + encodeURIComponent(ref))).overwrites; } catch (e) { toast(e.message, true); }
      draw();
    })();
    return wrap;
  }
  // a category's own settings page: its name and place, and the permissions every channel in it follows
  function categorySettings(s, name, start) {
    const names = () => [...new Set(s.channels.filter((c) => c.type !== 'thread').map((c) => c.category || 'Channels'))];
    const post = (path, body) => api('POST', '/api/servers/' + s.id + '/categories/' + path, body);
    const inp = h('input', { type: 'text', maxlength: 40, value: name });
    const count = s.channels.filter((c) => c.type !== 'thread' && (c.category || 'Channels') === name).length;
    const at = names().indexOf(name);
    const overview = h('div', {}, h('h4', { text: 'Overview' }), ...field('Category name', inp), h('div', { class: 'muted', style: 'margin:-4px 0 12px;font-size:13px', text: count + ' channel' + (count === 1 ? '' : 's') + ' in this category.' }),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px' },
        at > 0 ? h('button', { class: 'btn sm', text: 'Move up', onclick: guard(async () => { await post('move', { name, dir: -1 }); m.close(); }) }) : null,
        at < names().length - 1 ? h('button', { class: 'btn sm', text: 'Move down', onclick: guard(async () => { await post('move', { name, dir: 1 }); m.close(); }) }) : null,
        h('button', { class: 'btn sm', text: 'Add a channel…', onclick: () => { m.close(); channelEditor(s, null, name); } })));
    const panes = { overview, perms: permsPane(s, 'category', name, '', 'every channel in ' + name) };
    let cur = start === 'perms' ? 'perms' : 'overview';
    const nav = h('nav'), pane = h('div', { class: 'pane' }), feet = h('div', { style: 'display:flex;justify-content:flex-end;width:100%' });
    feet.append(h('button', { class: 'btn pri', text: 'Save changes', onclick: guard(async () => { if (inp.value.trim() && inp.value.trim() !== name) await post('rename', { name, new_name: inp.value }); m.close(); toast('Category saved!'); }) }));
    const redraw = () => {
      nav.textContent = '';
      for (const [k, l] of [['overview', 'Overview'], ['perms', 'Permissions']]) nav.append(h('button', { class: cur === k ? 'on' : '', text: l, onclick: () => { cur = k; redraw(); } }));
      if (names().length > 1) nav.append(h('button', { style: 'color:var(--danger);margin-top:12px', text: 'Delete category', onclick: () => { m.close(); deleteCategoryDialog(s, name); } }));
      pane.textContent = ''; pane.append(panes[cur]);
      feet.classList.toggle('hide', cur === 'perms');
    };
    const m = modal(name, h('div', { class: 'sgrid' }, nav, pane), feet, 'wide');
    m.el.querySelector('.mb2').style.cssText = 'padding:0;display:flex;flex-direction:column;flex:1;min-height:0';
    redraw();
    return m;
  }
  function deleteCategoryDialog(s, name) {
    const names = [...new Set(s.channels.filter((c) => c.type !== 'thread').map((c) => c.category || 'Channels'))];
    const sel = h('select', {}, ...names.filter((n) => n !== name).map((n) => h('option', { value: n, text: n })));
    const m = modal('Delete ' + name, h('div', {}, h('p', { class: 'muted', text: 'Categories are made of their channels, so no channel is deleted. Pick where the channels of ' + name + ' go:' }), ...field('Move channels to', sel)), h('button', { class: 'btn dng', text: 'Delete category', onclick: guard(async () => { await api('POST', '/api/servers/' + s.id + '/categories/delete', { name, move_to: sel.value }); m.close(); toast('Category deleted!'); }) }));
  }
  // a small people picker: search the server's members, tick the ones who get in (chosen people are shown as chips on top)
  function peoplePicker(s, chosen) {
    const box = h('div', { class: 'pp' });
    const chips = h('div', { class: 'pp-chips' });
    const search = h('input', { type: 'text', placeholder: 'Search people', maxlength: 40, 'aria-label': 'Search people' });
    const list = h('div', { class: 'pp-list' });
    const nameOf = (u) => u.nick || u.display || u.username;
    const all = () => (S.members[s.id] || []).filter((u) => u.id !== S.me.id);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      chips.textContent = '';
      for (const id of chosen) {
        const u = (S.members[s.id] || []).find((x) => x.id === id);
        chips.append(h('span', { class: 'chip pp-chip' }, u ? nameOf(u) : 'User ' + id, h('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove', onclick: () => { chosen.delete(id); draw(); } }, ico('x'))));
      }
      list.textContent = '';
      const rows = all().filter((u) => !q || (nameOf(u) + ' ' + u.username).toLowerCase().includes(q)).slice(0, 60);
      if (!rows.length) list.append(h('div', { class: 'muted', style: 'padding:8px;font-size:13px', text: S.members[s.id] ? 'Nobody matches that!' : 'Loading people...' }));
      for (const u of rows) list.append(h('label', { class: 'perm pp-row' }, h('input', { type: 'checkbox', checked: chosen.has(u.id), onchange: (e) => { e.target.checked ? chosen.add(u.id) : chosen.delete(u.id); draw(); } }), avatar(u, 'sm'), h('span', { text: nameOf(u) }), h('span', { class: 'muted', style: 'font-size:12px', text: '@' + u.username })));
    };
    search.oninput = draw;
    if (!S.members[s.id]) A.loadMembers(s.id).then(draw).catch(() => {});
    box.append(chips, search, list);
    draw();
    return box;
  }
  function markRead(c) {
    const r = (S.reads[c.id] ||= { last_id: 0, mentions: 0 });
    r.last_id = c.last_message;
    r.mentions = 0;
    r.unread = 0;
    api('POST', '/api/channels/' + c.id + '/ack', { message_id: c.last_message }).catch(() => {});
    A.renderRail();
    A.renderSide();
  }
  // one request clears the whole server, pings included (the screen updates at once, the server is told once)
  function clearServerLocal(s) {
    for (const c of s.channels) {
      const r = (S.reads[c.id] ||= { last_id: 0, mentions: 0 });
      r.last_id = Math.max(r.last_id || 0, c.last_message || 0);
      r.mentions = 0;
      r.unread = 0;
    }
  }
  function markServerRead(s) {
    clearServerLocal(s);
    api('POST', '/api/servers/' + s.id + '/ack').catch((e) => toast(e.message, true));
    A.renderRail();
    A.renderSide();
    toast('Everything in ' + s.name + ' is marked as read!');
  }
  function markAllRead() {
    for (const s of S.servers) clearServerLocal(s);
    api('POST', '/api/servers/ack-all').catch((e) => toast(e.message, true));
    A.renderRail();
    A.renderSide();
    toast('All your servers are marked as read!');
  }
  // right-click (or long-press) a server icon
  function railMenu(s, e) {
    const pings = s.channels.reduce((n, c) => n + ((S.reads[c.id] || {}).mentions || 0), 0);
    A.menu([
      { label: pings ? 'Clear ' + pings + ' ping' + (pings === 1 ? '' : 's') + ' and mark as read' : 'Mark server as read', run: () => markServerRead(s) },
      { label: A.isMuted('server', s.id) ? 'Unmute server' : 'Mute server', run: () => toggleMute('server', s.id) },
      myPerm(s, P.CREATE_INVITE) ? { label: 'Invite people', run: () => invite(s) } : null,
      '-',
      ...(window.PHFL ? window.PHFL.menuFor(s) : []),
      '-',
      { label: 'Mark all servers as read', run: markAllRead },
      '-',
      { label: 'My apps (make a bot)…', run: () => window.PHAPP && window.PHAPP.manager() },
    ], null, { x: e.clientX, y: e.clientY });
  }
  // ---------- switch account: the accounts signed in on this device, and a way to add another ----------
  async function switchAccounts() {
    const body = h('div', {});
    const m = modal('Switch account', body);
    const go = (u) => guard(async () => { await api('POST', '/api/accounts/switch', { id: u.id }); A.closeSocket(); location.href = '/'; })();
    const addForm = () => {
      body.textContent = '';
      const user = h('input', { type: 'text', maxlength: 32, placeholder: 'Username', autocomplete: 'username' }), pw = h('input', { type: 'password', maxlength: 200, placeholder: 'Password', autocomplete: 'current-password' });
      const doIt = guard(async () => { await api('POST', '/api/login', { username: user.value, password: pw.value }); A.closeSocket(); location.href = '/'; });
      pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') doIt(); });
      body.append(h('div', { class: 'muted', style: 'margin-bottom:10px', text: 'Sign in to another account. This one stays signed in, so you can switch back at any time.' }), ...field('Username', user), ...field('Password', pw), h('div', { style: 'display:flex;gap:8px;margin-top:12px' }, h('button', { class: 'btn', text: 'Back', onclick: () => draw() }), h('button', { class: 'btn pri', text: 'Sign in', onclick: doIt })));
      user.focus();
    };
    const draw = async () => {
      body.textContent = '';
      let r;
      try { r = await api('GET', '/api/accounts'); } catch (e) { body.append(h('div', { class: 'muted', text: e.message })); return; }
      const row = (u, cur) => h('div', { class: 'lrow' + (cur ? ' acct-now' : '') }, avatar(u, 'sm'), h('div', { class: 'g' }, h('b', { text: u.display }), h('div', { class: 'muted', text: '@' + u.username + (cur ? ' · signed in now' : '') })),
        cur ? null : h('div', { style: 'display:flex;gap:6px' }, h('button', { class: 'btn sm pri', text: 'Switch', onclick: () => go(u) }), h('button', { class: 'btn sm', title: 'Sign this account out of this device', 'aria-label': 'Remove ' + u.display, text: 'Remove', onclick: guard(async () => { await api('POST', '/api/accounts/forget', { id: u.id }); draw(); }) })));
      body.append(row(r.current, true), ...r.accounts.map((u) => row(u, false)));
      if (r.accounts.length + 1 < r.max) body.append(h('button', { class: 'btn', style: 'margin-top:12px', text: '+ Add another account', onclick: addForm }));
      else body.append(h('div', { class: 'muted', style: 'margin-top:10px', text: 'You can keep ' + r.max + ' accounts on this device. Remove one to add another.' }));
    };
    draw();
  }
  // ---------- categories: rename, move and delete ----------
  function categoryMenu(s, name, e) {
    const names = [...new Set(s.channels.filter((c) => c.type !== 'thread').map((c) => c.category || 'Channels'))];
    const at = names.indexOf(name), post = (path, body) => api('POST', '/api/servers/' + s.id + '/categories/' + path, body);
    A.menu([
      { label: 'Edit category…', run: () => categorySettings(s, name) },
      { label: 'Permissions…', run: () => categorySettings(s, name, 'perms') },
      { label: 'Add a channel…', run: () => channelEditor(s, null, name) },
      at > 0 ? { label: 'Move up', run: guard(async () => { await post('move', { name, dir: -1 }); }) } : null,
      at >= 0 && at < names.length - 1 ? { label: 'Move down', run: guard(async () => { await post('move', { name, dir: 1 }); }) } : null,
      names.length > 1 ? { label: 'Delete category…', red: true, run: () => deleteCategoryDialog(s, name) } : null,
    ], null, { x: e.clientX, y: e.clientY });
  }
  function channelMenu(s, c, e) {
    A.menu([
      c.type !== 'voice' ? { label: 'Mark as read', run: () => markRead(c) } : null,
      { label: 'Add to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, c.type === 'thread' ? 'thread' : 'channel', c.id) },
      { label: A.isMuted('channel', c.id) ? 'Unmute channel' : 'Mute channel', run: () => toggleMute('channel', c.id) },
      c.type !== 'voice' && c.type !== 'thread' && myPerm(s, P.MANAGE_MESSAGES) ? { label: c.locked ? 'Unlock channel' : 'Lock channel', run: () => window.PHM.lock(c) } : null,
      c.type !== 'voice' && myPerm(s, P.MANAGE_MESSAGES) ? { label: 'Clear recent messages…', red: true, run: () => window.PHM.purge(s, c) } : null,
      c.type === 'thread' ? (c.owner_id === S.me.id || myPerm(s, P.MANAGE_CHANNELS) ? { label: 'Delete thread', red: true, run: () => confirm('Delete the thread ' + c.name + ' and its messages?') && guard(async () => { await api('DELETE', '/api/channels/' + c.id); })() } : null) : myPerm(s, P.MANAGE_CHANNELS) ? { label: 'Edit channel', run: () => channelEditor(s, c) } : null,
    ], null, { x: e.clientX, y: e.clientY });
  }

  // ---------- server settings ----------
  const PERM_LIST = [[P.ADMIN, 'Administrator', 'Everything except Bypass AutoMod, and sees every channel'], [P.MANAGE_SERVER, 'Manage server', 'Name, icon and invites'], [P.MANAGE_CHANNELS, 'Manage channels', ''], [P.MANAGE_ROLES, 'Manage roles', 'Make and hand out roles below their own'], [P.MANAGE_MESSAGES, 'Manage messages', 'Delete and pin messages'], [P.KICK, 'Remove members', ''], [P.BAN, 'Ban members', ''], [P.TIMEOUT, 'Time out members', ''], [P.CONNECT, 'Connect to voice channels', ''], [P.MUTE_MEMBERS, 'Disconnect people from voice', ''], [P.MANAGE_EMOJIS, 'Manage emojis and sounds', 'Add and remove custom emojis and soundboard sounds'], [P.CREATE_INVITE, 'Create invites', ''], [P.SEND, 'Send messages', ''], [P.ATTACH, 'Attach files', ''], [P.REACT, 'Add reactions', ''], [P.MENTION_EVERYONE, 'Mention @everyone and any role', ''], [P.VIEW_AUDIT, 'View audit log', ''], [P.MANAGE_NICKS, 'Manage nicknames', ''], [P.CHANGE_NICK, 'Change own nickname', ''], [P.SPLASH, 'Use Splash effects', 'Send messages that make a splash'], [P.BYPASS_AUTOMOD, 'Bypass AutoMod', 'Their messages skip the blocked-word list, even for administrators']];
  function serverSettings(s, start) {
    const tabs = [['overview', 'Overview', P.MANAGE_SERVER], ['roles', 'Roles', P.MANAGE_ROLES], ['emojis', 'Emojis', P.MANAGE_EMOJIS], ['members', 'Members', P.MANAGE_ROLES], ['invites', 'Invites', P.MANAGE_SERVER], ['bans', 'Bans', P.BAN], ['automod', 'AutoMod', P.MANAGE_SERVER], ['audit', 'Audit log', P.VIEW_AUDIT], ['reports', 'Reports', 'mod']].filter((t) => (t[2] === 'mod' ? window.PHM && window.PHM.isMod(s) : myPerm(s, t[2])));
    if (!tabs.length) return toast('You cannot change settings here!', true);
    let cur = (start && tabs.find((t) => t[0] === start)) ? start : tabs[0][0];
    const nav = h('nav');
    const pane = h('div', { class: 'pane' });
    const grid = h('div', { class: 'sgrid' }, nav, pane);
    const draw = () => {
      nav.textContent = '';
      for (const [k, l] of tabs) nav.append(h('button', { class: cur === k ? 'on' : '', text: l, onclick: () => { cur = k; draw(); } }));
      if (s.owner_id === S.me.id || A.hasSM(8192)) nav.append(h('button', { style: 'color:var(--danger)', text: 'Delete server', onclick: () => confirm('Delete ' + s.name + ' for everyone? This cannot be undone.') && guard(async () => { await api('DELETE', '/api/servers/' + s.id); m.close(); })() }));
      pane.textContent = '';
      ({ overview, roles, emojis, members, invites, bans, automod, audit, reports: (el, sv) => window.PHM.serverReportsPane(el, sv) })[cur](pane, s);
    };
    const m = modal(s.name, grid, null, 'wide');
    m.redraw = () => draw();
    m.el.querySelector('.mb2').style.cssText = 'padding:0;display:flex;flex-direction:column;flex:1;min-height:0';
    draw();
  }

  // ---------- server events: plan something and see who is interested ----------
  const whenStr = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const countdown = (t) => {
    const d = t - Date.now();
    if (d <= 0) return 'Happening now!';
    const mins = Math.round(d / 6e4);
    if (mins < 60) return 'In ' + mins + ' min';
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return 'In ' + hrs + ' hour' + (hrs === 1 ? '' : 's');
    return 'In ' + Math.round(hrs / 24) + ' days';
  };
  let evRedraw = null;
  function eventsDialog(s) {
    const list = h('div', { class: 'evlist' });
    const draw = () => {
      list.textContent = '';
      const evs = S.events[s.id] || [];
      if (!evs.length) list.append(h('div', { class: 'muted', style: 'padding:14px 4px', text: 'No events planned. ' + (myPerm(s, P.MANAGE_SERVER) ? 'Press “Plan an event” to start one!' : 'Check back later!') }));
      for (const e of evs) {
        const live = e.starts <= Date.now() && (!e.ends || e.ends > Date.now());
        list.append(h('div', { class: 'evcard' + (live ? ' live' : '') },
          h('div', { class: 'evdate' }, h('b', { text: new Date(e.starts).toLocaleDateString([], { month: 'short' }).toUpperCase() }), h('span', { text: new Date(e.starts).getDate() })),
          h('div', { class: 'evbody' }, h('div', { class: 'evname', text: e.name }), h('div', { class: 'muted', text: whenStr(e.starts) + (e.location ? ' · ' + e.location : '') }), e.description ? h('div', { class: 'evdesc', text: e.description }) : null, h('div', { class: 'evmeta' }, h('span', { class: 'evtag' + (live ? ' live' : ''), text: countdown(e.starts) }), h('span', { class: 'muted', text: e.interested + ' interested' }))),
          h('div', { class: 'evact' },
            h('button', { class: 'btn sm' + (e.me ? ' pri' : ''), text: e.me ? 'Interested ✓' : 'Interested', onclick: guard(async () => { const r = await api(e.me ? 'DELETE' : 'PUT', '/api/events/' + e.id + '/interest'); e.me = r.me; e.interested = r.interested; draw(); }) }),
            myPerm(s, P.MANAGE_SERVER) ? h('button', { class: 'btn sm dng', text: 'Remove', onclick: () => confirm('Remove the event ' + e.name + '?') && guard(async () => { await api('DELETE', '/api/events/' + e.id); })() }) : null)));
      }
    };
    evRedraw = draw;
    const load = async () => {
      try {
        S.events[s.id] = (await api('GET', '/api/servers/' + s.id + '/events')).events;
        draw();
      } catch (e) { toast(e.message, true); }
    };
    const head = h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px' }, h('div', { class: 'muted', text: 'Events show up for everyone in ' + s.name + '.' }), myPerm(s, P.MANAGE_SERVER) ? h('button', { class: 'btn pri sm', text: '+ Plan an event', onclick: () => eventForm(s, load) }) : null);
    const m = modal('Events', h('div', {}, head, list));
    const old = m.close;
    draw();
    load();
    return m;
  }
  function eventForm(s, done) {
    const name = h('input', { type: 'text', maxlength: 80, placeholder: 'Movie night' });
    const where = h('input', { type: 'text', maxlength: 100, placeholder: 'A voice channel or a link' });
    const desc = h('textarea', { rows: 3, maxlength: 500, placeholder: 'What is it about?' });
    const soon = new Date(Date.now() + 36e5);
    soon.setMinutes(0, 0, 0);
    const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const starts = h('input', { type: 'datetime-local', value: iso(soon) });
    const ends = h('input', { type: 'datetime-local', value: '' });
    const m = modal('Plan an event', h('div', {}, ...field('Name', name), ...field('Starts', starts), ...field('Ends (optional)', ends), ...field('Where', where), ...field('Description', desc), h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn pri', text: 'Create event', onclick: guard(async () => {
      await api('POST', '/api/servers/' + s.id + '/events', { name: name.value, description: desc.value, location: where.value, starts: new Date(starts.value).getTime(), ends: ends.value ? new Date(ends.value).getTime() : 0 });
      m.close();
      toast('Event planned!');
      done && done();
    }) }))));
  }
  // ---------- AutoMod: blocked words ----------
  function automod(el, s) {
    const on = h('input', { type: 'checkbox', style: 'width:auto' });
    const words = h('textarea', { rows: 6, placeholder: 'one word or phrase per line', maxlength: 3200 });
    el.append(h('h4', { text: 'AutoMod' }), h('div', { class: 'muted', style: 'margin-bottom:10px', text: 'Messages with these words are stopped before they are posted. The server owner and any role with the Bypass AutoMod power are not held back (Administrator alone does not skip it). Look-alike spellings like b4d are caught too!' }), h('label', { class: 'perm' }, on, h('span', { text: 'Turn AutoMod on' })), ...field('Blocked words', words), h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn pri', text: 'Save', onclick: guard(async () => {
      await api('PUT', '/api/servers/' + s.id + '/automod', { on: on.checked, words: words.value.split('\n').map((w) => w.trim()).filter(Boolean) });
      toast('AutoMod saved!');
    }) })));
    api('GET', '/api/servers/' + s.id + '/automod').then((r) => { on.checked = r.automod.on; words.value = r.automod.words.join('\n'); }).catch((e) => toast(e.message, true));
  }
  // the server banner: a wide picture across the top of the server (cropped 3:1, then made smaller so it loads fast)
  async function shrinkImage(file, maxW) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture cannot be opened!')); i.src = url; });
    const k = Math.min(1, maxW / img.naturalWidth);
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    for (const q of [0.88, 0.78, 0.66, 0.5]) { const d = cv.toDataURL('image/jpeg', q); if (d.length * 0.75 <= 650 * 1024) return d; }
    throw new Error('That picture is too detailed: pick a simpler one!');
  }
  function bannerPick(current) {
    let value;
    const prev = h('div', { class: 'bn-prev' });
    const show = (src) => { prev.style.backgroundImage = src ? 'url("' + src + '")' : ''; prev.classList.toggle('empty', !src); prev.textContent = src ? '' : 'No banner yet'; };
    show(current ? blobUrl(current) : null);
    const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const cf = window.PHE ? await window.PHE.edit(f, { ratio: 3, title: 'Crop the server banner' }) : f;
        if (!cf) return;
        value = await shrinkImage(cf, 1200);
        show(value);
      } catch (err) { toast(err.message, true); }
    } });
    return { el: h('div', { style: 'margin-top:12px' }, h('label', { class: 'f', text: 'Server banner' }), prev,
      h('div', { style: 'display:flex;gap:8px;margin-top:6px' }, h('button', { class: 'btn sm', type: 'button', text: 'Change banner', onclick: () => inp.click() }), h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: () => { value = ''; show(null); } }), inp)),
      get value() { return value; } };
  }
  // ---------- Server Tags: 3 to 5 letters and an icon that members can wear after their name ----------
  const TAG_ICONS = ['star', 'heart', 'flame', 'bolt', 'crown', 'shield', 'sword', 'swords', 'gem', 'diamond', 'leaf', 'sprout', 'moon', 'sun', 'cat', 'dog', 'bird', 'fish', 'ghost', 'skull', 'rocket', 'sparkles', 'wand', 'trophy', 'target', 'gamepad', 'headphones', 'palette', 'camera', 'globe', 'coffee', 'cake', 'smile', 'compass', 'key', 'book', 'code', 'cloud', 'flag', 'anchor'];
  const tagPicture = (file) => new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const k = Math.min(64 / img.width, 64 / img.height); x.drawImage(img, (64 - img.width * k) / 2, (64 - img.height * k) / 2, img.width * k, img.height * k); URL.revokeObjectURL(url); res(c.toDataURL('image/png')); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That picture could not be read!')); };
    img.src = url;
  });
  function tagEditor(s) {
    let icon = s.tag_icon || '', custom = null;
    const text = h('input', { type: 'text', maxlength: 5, value: s.tag || '', placeholder: 'ABCD', style: 'width:110px;text-transform:uppercase;font-weight:700;letter-spacing:.06em' });
    const prev = h('div', { style: 'margin:6px 0' });
    const grid = h('div', { class: 'tagicons' });
    const draw = () => {
      prev.textContent = '';
      const t = text.value.trim().toUpperCase();
      prev.append(h('span', { class: 'muted', text: 'Looks like: ' }), t.length >= 3 ? A.tagEl({ t, i: custom ? '' : icon }) || '' : h('span', { class: 'muted', text: 'type 3 to 5 letters or numbers' }));
      if (custom && t.length >= 3) { const pic = h('img', { src: custom, alt: '', style: 'width:16px;height:16px;border-radius:4px;margin-left:6px;vertical-align:middle' }); prev.append(pic); }
      grid.textContent = '';
      grid.append(h('button', { type: 'button', class: 'tagic' + (!icon && !custom ? ' on' : ''), title: 'No icon', text: 'none', onclick: () => { icon = ''; custom = null; draw(); } }));
      for (const n of TAG_ICONS) grid.append(h('button', { type: 'button', class: 'tagic' + (!custom && icon === 'p:' + n ? ' on' : ''), title: n, onclick: () => { icon = 'p:' + n; custom = null; draw(); } }, A.ico(n)));
    };
    text.addEventListener('input', draw);
    const up = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml', class: 'hide', onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { custom = await tagPicture(f); icon = ''; draw(); } catch (x) { toast(x.message, true); } } });
    const save = h('button', { class: 'btn pri sm', type: 'button', text: 'Save tag', onclick: guard(async () => {
      const t = text.value.trim().toUpperCase();
      if (t && !/^[A-Z0-9]{3,5}$/.test(t)) return toast('A tag is 3 to 5 letters or numbers!', true);
      const body = { tag: t }; if (custom) body.icon = custom; else if (icon !== (s.tag_icon || '')) body.icon = icon;
      const r = await api('PUT', '/api/servers/' + s.id + '/tag', body);
      Object.assign(s, r.server); toast(t ? 'Server tag saved!' : 'Server tag removed!');
    }) });
    draw();
    return h('div', { class: 'tagbox' }, h('label', { class: 'f', text: 'Server tag' }), h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:6px', text: '3 to 5 letters with an icon. Members can wear it after their name. Leave it empty for no tag!' }), h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, text, h('button', { class: 'btn sm', type: 'button', text: 'Upload an icon', onclick: () => up.click() }), up, save), prev, grid);
  }
  function overview(el, s) {
    const name = h('input', { type: 'text', maxlength: 60, value: s.name });
    const desc = h('input', { type: 'text', maxlength: 200, value: s.description });
    const color = h('input', { type: 'color', value: s.color, style: 'width:60px;padding:2px;height:36px' });
    const icon = imagePick(s.icon, 'Change icon', 256 * 1024, false, 'Crop the server icon');
    const banner = bannerPick(s.banner);
    const sys = h('select', {}, h('option', { value: '', text: 'None' }), ...s.channels.map((c) => h('option', { value: c.id, text: '#' + c.name })));
    sys.value = s.system_channel || '';
    const tagBox = tagEditor(s);
    el.append(h('h4', { text: 'Overview' }), icon.el, banner.el, ...field('Name', name), ...field('Description', desc), ...field('Color', color), ...field('Welcome messages go to', sys), tagBox, h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn pri', text: 'Save', onclick: guard(async () => {
      const body = { name: name.value, description: desc.value, color: color.value, system_channel: sys.value ? Number(sys.value) : null };
      if (icon.value !== undefined) body.icon = icon.value;
      if (banner.value !== undefined) body.banner = banner.value;
      await api('PATCH', '/api/servers/' + s.id, body);
      toast('Saved!');
    }) })));
  }

  // ---------- role style editor: solid, gradient or holographic names, moving or still, with a glow (like Discord's Enhanced Role Styles) ----------
  const PRESETS = [
    [['#ff6b6b', '#d92d3a'], ['#ffb45e', '#e8903a'], ['#4ade80', '#16a36a'], ['#7ee8fa', '#38b6e8'], ['#a78bfa', '#6d5ae6'], ['#ff7ac8', '#ff4fa3']],
    [['#e8b4b0', '#b98686'], ['#e6c99a', '#c9a86e'], ['#9fcc9a', '#6fa874'], ['#e4ecf2', '#94a5b8'], ['#a89be0', '#7a6cc7'], ['#d98cb0', '#b05d86']],
  ];
  // the extra styles: their names, how many colors they use, and quick color choices
  const FXN = [['neon', 'Neon'], ['aurora', 'Aurora'], ['fire', 'Fire'], ['ocean', 'Ocean'], ['metal', 'Metal'], ['glitch', 'Glitch'], ['sparkle', 'Sparkle'], ['pulse', 'Pulse'], ['outline', 'Outline'], ['retro', 'Retro 3D']];
  const FX_TWO = ['aurora', 'fire', 'ocean'];
  const FX_QUICK = {
    neon: [['#ff2bd6'], ['#22d3ee'], ['#a3ff3f'], ['#ff9b3d'], ['#8aa4ff'], ['#ff4d4d']],
    aurora: [['#34d399', '#818cf8'], ['#22d3ee', '#f472b6'], ['#a3e635', '#38bdf8'], ['#f0abfc', '#67e8f9']],
    fire: [['#ff3b1f', '#ffb000'], ['#b91c1c', '#fb923c'], ['#7c3aed', '#f0abfc'], ['#0ea5e9', '#a5f3fc']],
    ocean: [['#0ea5e9', '#22d3ee'], ['#2563eb', '#67e8f9'], ['#0d9488', '#a7f3d0'], ['#1e3a8a', '#38bdf8']],
    metal: [['#f5c451'], ['#c9d1da'], ['#cd7f32'], ['#a7b6d3'], ['#e8a0bf'], ['#7dd3a8']],
    glitch: [['#ffffff'], ['#a3ff3f'], ['#ffd24d'], ['#9db4ff']],
    sparkle: [['#ff7ac8'], ['#7ee8fa'], ['#ffd24d'], ['#c4a8ff']],
    pulse: [['#ff6b6b'], ['#4ade80'], ['#7ee8fa'], ['#ffb45e']],
    outline: [['#ffffff'], ['#22d3ee'], ['#ff9b3d'], ['#f472b6']],
    retro: [['#ff6b6b'], ['#ffd24d'], ['#4ade80'], ['#7ee8fa'], ['#c4a8ff']],
  };
  // the five colorways of Reflection Shine (Chlorine, Tangerine, Aqua, Sunburn, Lagoon) and a few friends
  const GLOSSY = [['#22d3ee', 'Chlorine'], ['#ff7a1a', 'Tangerine'], ['#0ea5e9', 'Aqua'], ['#f4511e', 'Sunburn'], ['#06b6d4', 'Lagoon'], ['#ff9b3d', 'Mint'], ['#a78bfa', 'Violet'], ['#ff5fa8', 'Bubblegum'], ['#facc15', 'Sunshine'], ['#64748b', 'Slate']];
  const swatchBg = (x) => (x.style && x.style.m === 'glossy' ? x.style.c1 : x.style && x.style.m !== 'solid' ? 'linear-gradient(135deg,' + (x.style.m === 'holo' ? A.HOLO.join(',') : x.style.c1 + ',' + (x.style.c2 || x.style.c1)) + ')' : x.color || '#8fa8a0');
  // color sliders: hue, saturation and lightness (with live gradient tracks), kept in step with a color box
  const hexToHsl = (hex) => {
    const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let hh = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hh *= 60;
    }
    return [Math.round(hh), Math.round(s * 100), Math.round(l * 100)];
  };
  const hslToHex = (hh, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  function roleStyleEditor(r) {
    const st = r.style || {};
    let mode = st.m || 'solid';
    let anim = !!st.a;
    let glow = !!st.g;
    const c1 = h('input', { type: 'color', value: st.c1 || r.color || '#ff9b3d', class: 'rs-pick' });
    const c2 = h('input', { type: 'color', value: st.c2 || '#38b6e8', class: 'rs-pick' });
    const isPic = (v) => /^b:\d+$/.test(v || '');
    let iconPic = isPic(r.icon) ? r.icon : '';   // the stored picture, or ''
    let iconImg;                                   // a new picture to upload (data URL), '' to remove, or undefined for no change
    const icon = h('input', { type: 'text', maxlength: 4, value: isPic(r.icon) ? '' : r.icon || '', placeholder: '🎉', style: 'max-width:90px;text-align:center', disabled: r.is_default });
    const picShow = h('span', { class: 'ricon-prev' });
    const picInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const v = await cropped(f, 'Crop the role icon', 64 * 1024, 64, [32, 64, 128]);
        if (v === null) return;
        iconImg = v;
        icon.value = '';
        draw();
      } catch (x) { toast(x.message, true); }
    } });
    const showIcon = () => {
      picShow.textContent = '';
      const src = iconImg ? iconImg : iconImg === '' ? '' : iconPic ? blobUrl(Number(iconPic.slice(2))) : '';
      if (src) picShow.append(h('img', { src, alt: '' }));
      return src;
    };
    const dropper = (input) => h('button', { type: 'button', class: 'rs-eye', title: 'Pick a color from the screen', 'aria-label': 'Pick a color from the screen', onclick: async () => {
      if (!window.EyeDropper) return toast('Your browser cannot pick colors from the screen. Use the color box instead!', true);
      try {
        const res = await new window.EyeDropper().open();
        input.value = res.sRGBHex;
        draw();
      } catch (e) { /* closed without picking */ }
    } }, ico('edit'));
    const iconNow = () => (iconImg !== undefined ? iconImg : iconPic ? iconPic : icon.value);
    const current = () => ({ m: mode, c1: c1.value, c2: c2.value, a: anim && mode !== 'solid', g: glow });
    const nameEl = h('span', { class: 'nm' });
    const preview = h('div', { class: 'rs-prev' }, avatar(S.me, ''), h('div', {}, h('div', { class: 'rs-who' }, nameEl, h('span', { class: 'ricon' })), h('div', { text: 'wow this looks so cool' })));
    const modeBtns = h('div', { class: 'seg' });
    const stage = h('div', { class: 'rs-colors' });
    const chips = h('div', { class: 'rs-presets' });
    const flags = h('div', { class: 'rs-flags' });
    function draw() {
      nameEl.textContent = S.me.display || S.me.username;
      A.styleName(nameEl, { color: c1.value, style: current() });
      const rp = preview.querySelector('.ricon');
      rp.textContent = '';
      const src = showIcon();
      if (src) rp.append(h('img', { class: 'pic', src, alt: '' })); else rp.textContent = icon.value;
      modeBtns.textContent = '';
      for (const [k, l] of [['solid', 'Solid'], ['gradient', 'Gradient'], ['holo', 'Holographic'], ['glossy', 'Glossy'], ...FXN]) modeBtns.append(h('button', { type: 'button', class: mode === k ? 'on' : '', text: l, onclick: () => { mode = k; draw(); } }));
      stage.textContent = '';
      if (mode !== 'holo') stage.append(h('div', { class: 'rs-pair' }, h('div', {}, h('label', {}, mode === 'glossy' ? 'Base color' : 'Color', h('span', { class: 'rs-well' }, c1, dropper(c1)))), mode === 'gradient' || FX_TWO.includes(mode) ? h('div', {}, h('label', {}, 'Second color', h('span', { class: 'rs-well' }, c2, dropper(c2)))) : null));
      else stage.append(h('div', { class: 'muted', style: 'font-size:13px', text: 'Holographic names shimmer through pink, blue and yellow!' }));
      chips.textContent = '';
      if (mode === 'glossy') {
        chips.append(h('div', { class: 'muted', style: 'font-size:13px;margin-bottom:6px', text: 'Glossy is the Reflection Shine look from the Poolside styles: glassy, rounded letters with a bright reflection on the top half. Pick its color!' }));
        chips.append(h('div', { class: 'rs-row' }, GLOSSY.map(([hex, nm]) => h('button', { type: 'button', class: 'rs-chip gl', title: nm, style: '--g-m:' + hex, onclick: () => { c1.value = hex; draw(); } }))));
      }
      if (FX_QUICK[mode]) chips.append(h('div', { class: 'rs-row' }, FX_QUICK[mode].map(([a, b]) => h('button', { type: 'button', class: 'rs-chip', title: a + (b ? ' to ' + b : ''), style: 'background:linear-gradient(180deg,' + a + ',' + (b || a) + ')', onclick: () => { c1.value = a; if (b) c2.value = b; draw(); } }))));
      if (mode === 'gradient') for (const row of PRESETS) chips.append(h('div', { class: 'rs-row' }, row.map(([a, b]) => h('button', { type: 'button', class: 'rs-chip', title: a + ' to ' + b, style: 'background:linear-gradient(180deg,' + a + ',' + b + ')', onclick: () => { c1.value = a; c2.value = b; draw(); } }))));
      flags.textContent = '';
      if (mode !== 'solid') flags.append(h('label', { class: 'perm' }, h('input', { type: 'checkbox', checked: anim, style: 'width:auto', onchange: (e) => { anim = e.target.checked; draw(); } }), h('span', { text: mode === 'glossy' ? 'Sweep a shine across the name' : FX_QUICK[mode] ? 'Animate it' : 'Animate the gradient' })));
      flags.append(h('label', { class: 'perm' }, h('input', { type: 'checkbox', checked: glow, style: 'width:auto', onchange: (e) => { glow = e.target.checked; draw(); } }), h('span', { text: 'Make the name glow' })));
    }
    c1.oninput = draw;
    c2.oninput = draw;
    icon.oninput = () => { if (icon.value) iconImg = iconPic ? '' : undefined; draw(); };
    draw();
    const el = h('div', { class: 'rs-ed' }, h('label', { class: 'f', text: 'Role style' }), preview, modeBtns, stage, chips, flags, h('label', { class: 'f', text: 'Role icon (an emoji or your own picture)' }), h('div', { class: 'rs-icon' }, icon, picShow, h('button', { type: 'button', class: 'btn sm', text: 'Upload picture', disabled: r.is_default, onclick: () => picInput.click() }), h('button', { type: 'button', class: 'btn sm', text: 'Clear', disabled: r.is_default, onclick: () => { icon.value = ''; iconImg = iconPic ? '' : undefined; draw(); } }), picInput));
    // what to send when saving: an emoji, a new picture, or a request to remove the old one
    const iconBody = () => (iconImg ? { icon_image: iconImg } : iconImg === '' && !icon.value ? { icon_image: '' } : icon.value ? { icon: icon.value } : iconPic && iconImg === undefined ? {} : { icon: '' });
    return { el, get: () => current(), icon: () => icon.value, iconBody };
  }
  function roles(el, s) {
    let sel = null;
    const left = h('div', { style: 'width:200px;flex:none' });
    const right = h('div', { style: 'flex:1;min-width:0' });
    const draw = () => {
      left.textContent = '';
      left.append(h('button', { class: 'btn sm', style: 'margin-bottom:8px', text: '+ New role', onclick: guard(async () => {
        const r = await api('POST', '/api/servers/' + s.id + '/roles', { name: 'New role', perms: 0 });
        sel = r.role.id;
        await sync();
      }) }));
      for (const r of s.roles) left.append(h('button', { class: 'ch' + (sel === r.id ? ' on' : ''), 'data-leave': '1', 'data-rid': r.id, onclick: () => { sel = r.id; draw(); } }, h('i', { class: 'swatch', style: 'background:' + swatchBg(r) }), A.styleName(h('span', { class: 'nm', text: r.name }), r), A.roleIconEl(r.icon)));
      // roles can be dragged into a new order: the top of the list is the strongest (you can only move roles below your own highest one)
      if (window.PHDND && myPerm(s, P.MANAGE_ROLES)) {
        const myTop = s.my.owner || S.admin || S.mod ? 1e9 : Math.max(-1, ...s.roles.filter((x) => (s.my.role_ids || []).includes(x.id)).map((x) => x.position));
        window.PHDND.roles(left, s, (id) => { const ro = s.roles.find((x) => x.id === id); return ro && !ro.is_default && ro.position < myTop; }, () => draw());
      }
      right.textContent = '';
      const r = s.roles.find((x) => x.id === sel);
      if (!r) return right.append(h('div', { class: 'muted', text: 'Pick a role to edit it. Roles higher in the list outrank the ones below.' }));
      const name = h('input', { type: 'text', maxlength: 40, value: r.name, disabled: r.is_default });
      const color = h('input', { type: 'color', value: r.color || '#ff9b3d', style: 'width:60px;padding:2px;height:36px' });
      let hasColor = !!r.color;
      color.oninput = () => (hasColor = true);
      const pos = h('input', { type: 'number', min: 1, max: 998, value: r.position, disabled: r.is_default });
      const hoist = h('input', { type: 'checkbox', checked: r.hoist, disabled: r.is_default, style: 'width:auto' });
      const ment = h('input', { type: 'checkbox', checked: r.mentionable, disabled: r.is_default, style: 'width:auto' });
      const styleEd = roleStyleEditor(r);
      const perms = h('div');
      const bits = new Set(PERM_LIST.filter(([b]) => r.perms & b).map(([b]) => b));
      for (const [b, l, d] of PERM_LIST) perms.append(h('label', { class: 'perm' }, h('input', { type: 'checkbox', checked: bits.has(b), disabled: !(s.my.owner || (s.my.perms & b)), onchange: (e) => (e.target.checked ? bits.add(b) : bits.delete(b)) }), h('span', {}, h('b', { text: l }), d ? h('div', { class: 'muted', style: 'font-size:12px', text: d }) : null)));
      right.append(h('h4', { text: r.is_default ? 'Everyone (default powers)' : 'Edit role' }), ...field('Name', name), ...field('Color', h('div', { style: 'display:flex;gap:8px;align-items:center' }, color, h('button', { class: 'btn sm', text: 'No color', onclick: () => { hasColor = false; color.value = '#ff9b3d'; } }))), ...field('Rank (higher is above)', pos), styleEd.el, h('label', { class: 'perm' }, hoist, h('span', { text: 'Show members of this role separately in the list' })), h('label', { class: 'perm' }, ment, h('span', { text: 'Anyone can mention this role' })), h('label', { class: 'f', text: 'Powers' }), perms, h('div', { style: 'display:flex;gap:8px;margin-top:12px' }, h('button', { class: 'btn pri', text: 'Save', onclick: guard(async () => {
        await api('PATCH', '/api/roles/' + r.id, { name: name.value, color: hasColor ? color.value : '', position: Number(pos.value), hoist: hoist.checked, mentionable: ment.checked, style: styleEd.get(), ...styleEd.iconBody(), perms: [...bits].reduce((a, b) => a | b, 0) });
        await sync();
        toast('Saved!');
      }) }), r.is_default ? null : h('button', { class: 'btn dng', text: 'Delete role', onclick: () => confirm('Delete the role ' + r.name + '?') && guard(async () => { await api('DELETE', '/api/roles/' + r.id); sel = null; await sync(); })() })));
    };
    const sync = async () => {
      const f = await api('GET', '/api/servers/' + s.id);
      s.roles = f.roles;
      s.my = f.my;
      draw();
    };
    el.append(h('h4', { text: 'Roles' }), h('div', { style: 'display:flex;gap:16px;flex-wrap:wrap' }, left, right));
    draw();
  }

  // ---------- picture cropper: drag to move, scroll or slide to zoom, see it at real emoji sizes ----------
  // Resolves with { dataUrl } (a square picture), { original: true } (keep a GIF as it is) or null if cancelled.
  function cropDialog(file, opts) {
    opts = opts || {};
    const SIZE = 320;
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      const finish = (v) => { URL.revokeObjectURL(url); resolve(v); };
      img.onerror = () => { toast('That picture could not be opened!', true); finish(null); };
      img.onload = () => {
        const W = img.naturalWidth, H = img.naturalHeight;
        const fit = Math.min(SIZE / W, SIZE / H);       // the whole picture inside the square
        const fill = Math.max(SIZE / W, SIZE / H);      // the square completely covered
        let scale = fit, ox = (SIZE - W * fit) / 2, oy = (SIZE - H * fit) / 2;
        const cv = h('canvas', { width: SIZE, height: SIZE, class: 'crop-cv', title: 'Drag to move, scroll to zoom' });
        const ctx = cv.getContext('2d');
        const zoom = h('input', { type: 'range', min: 0, max: 100, value: 0, class: 'cs-range', 'aria-label': 'Zoom' });
        const outSel = h('select', { style: 'width:auto' }, ...(opts.sizes || [64, 128, 256]).map((n) => h('option', { value: n, text: n + ' × ' + n })));
        outSel.value = String(opts.size || 128);
        const prevBig = h('canvas', { width: 64, height: 64, class: 'crop-prev' });
        const prevMid = h('canvas', { width: 32, height: 32, class: 'crop-prev' });
        const prevSm = h('canvas', { width: 22, height: 22, class: 'crop-prev' });
        const maxScale = fill * 6;
        const clamp = () => {
          // keep at least a little of the picture in view
          ox = Math.min(SIZE - 24, Math.max(24 - W * scale, ox));
          oy = Math.min(SIZE - 24, Math.max(24 - H * scale, oy));
        };
        const paint = (c, n) => {
          const x = c.getContext('2d');
          x.clearRect(0, 0, n, n);
          x.imageSmoothingQuality = 'high';
          x.drawImage(img, ox * (n / SIZE), oy * (n / SIZE), W * scale * (n / SIZE), H * scale * (n / SIZE));
        };
        const draw = () => {
          clamp();
          ctx.clearRect(0, 0, SIZE, SIZE);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, ox, oy, W * scale, H * scale);
          paint(prevBig, 64); paint(prevMid, 32); paint(prevSm, 22);
          zoom.value = String(Math.round(((scale - fit) / (maxScale - fit)) * 100));
        };
        const setScale = (ns, cx, cy) => {
          ns = Math.min(maxScale, Math.max(fit * 0.4, ns));
          // zoom around the point (cx, cy) so it stays under the pointer
          ox = cx - ((cx - ox) / scale) * ns;
          oy = cy - ((cy - oy) / scale) * ns;
          scale = ns;
          draw();
        };
        zoom.oninput = () => setScale(fit + (Number(zoom.value) / 100) * (maxScale - fit), SIZE / 2, SIZE / 2);
        let drag = null;
        cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy }; cv.setPointerCapture(e.pointerId); cv.classList.add('grab'); });
        cv.addEventListener('pointermove', (e) => { if (!drag) return; ox = drag.ox + (e.clientX - drag.x); oy = drag.oy + (e.clientY - drag.y); draw(); });
        const up = () => { drag = null; cv.classList.remove('grab'); };
        cv.addEventListener('pointerup', up);
        cv.addEventListener('pointercancel', up);
        cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); setScale(scale * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
        cv.addEventListener('keydown', (e) => {
          const step = e.shiftKey ? 20 : 6;
          if (e.key === 'ArrowLeft') ox -= step; else if (e.key === 'ArrowRight') ox += step; else if (e.key === 'ArrowUp') oy -= step; else if (e.key === 'ArrowDown') oy += step;
          else if (e.key === '+' || e.key === '=') return setScale(scale * 1.1, SIZE / 2, SIZE / 2);
          else if (e.key === '-') return setScale(scale / 1.1, SIZE / 2, SIZE / 2);
          else return;
          e.preventDefault();
          draw();
        });
        cv.tabIndex = 0;
        const make = () => {
          const n = Number(outSel.value);
          const out = document.createElement('canvas');
          out.width = n; out.height = n;
          const x = out.getContext('2d');
          x.imageSmoothingQuality = 'high';
          if (circle) { x.beginPath(); x.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); x.clip(); }   // the corners stay see-through
          x.drawImage(img, ox * (n / SIZE), oy * (n / SIZE), W * scale * (n / SIZE), H * scale * (n / SIZE));
          let data = out.toDataURL('image/png');
          if (data.length > (opts.max || 256 * 1024) * 1.33) data = out.toDataURL('image/webp', 0.9);   // photos are smaller as WebP
          return data;
        };
        const isGif = file.type === 'image/gif';
        // circle crop: the picture is cut to a circle and the part that gets cut off is dimmed
        let circle = !!opts.round;
        const stage = h('div', { class: 'crop-stage' + (circle ? ' circle' : '') }, cv, h('div', { class: 'crop-guide', 'aria-hidden': 'true' }), h('div', { class: 'crop-dim', 'aria-hidden': 'true' }));
        const prevs = h('div', { class: 'crop-prevs' + (circle ? ' round' : '') }, prevBig, prevMid, prevSm, h('span', { class: 'muted', style: 'font-size:12px', text: 'in chat' }));
        const circleBox = h('input', { type: 'checkbox', checked: circle, style: 'width:auto', onchange: (e) => { circle = e.target.checked; stage.classList.toggle('circle', circle); prevs.classList.toggle('round', circle); } });
        const body = h('div', { class: 'crop' },
          stage,
          h('div', { class: 'crop-side' },
            h('label', { class: 'f', style: 'margin-top:0', text: 'Zoom' }), zoom,
            h('div', { class: 'crop-tools' }, h('button', { class: 'btn sm', type: 'button', text: 'Fit all', onclick: () => { scale = fit; ox = (SIZE - W * fit) / 2; oy = (SIZE - H * fit) / 2; draw(); } }), h('button', { class: 'btn sm', type: 'button', text: 'Fill square', onclick: () => { scale = fill; ox = (SIZE - W * fill) / 2; oy = (SIZE - H * fill) / 2; draw(); } })),
            h('label', { class: 'f', text: 'Saved size' }), outSel,
            h('label', { class: 'perm', style: 'margin:10px 0 2px' }, circleBox, h('span', { text: 'Circle crop (dims what gets cut off)' })),
            h('label', { class: 'f', text: 'How it will look' }), prevs,
            isGif ? h('div', { class: 'muted', style: 'font-size:12px;margin-top:10px', text: 'This is a GIF. Cropping makes a still picture. To keep it moving, use “Keep animation”.' }) : null));
        const foot = h('div', { style: 'display:flex;gap:8px;justify-content:flex-end;width:100%;flex-wrap:wrap' },
          h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => { m.close(); finish(null); } }),
          isGif ? h('button', { class: 'btn', type: 'button', text: 'Keep animation', onclick: () => { m.close(); finish({ original: true }); } }) : null,
          h('button', { class: 'btn pri', type: 'button', text: 'Use this crop', onclick: () => { const d = make(); m.close(); finish({ dataUrl: d }); } }));
        const m = modal(opts.title || 'Crop your picture', body, foot, 'crop-modal');
        const origClose = m.close;
        m.bg.addEventListener('mousedown', (e) => { if (e.target === m.bg) finish(null); });
        draw();
        cv.focus();
      };
      img.src = url;
    });
  }
  function emojis(el, s) {
    const list = h('div');
    const name = h('input', { type: 'text', maxlength: 32, placeholder: 'emoji_name', style: 'max-width:200px' });
    let picked = null;   // { dataUrl, name } after cropping, or { file, name } to keep a GIF as it is
    const prev = h('div', { class: 'emo-pick' }, h('span', { class: 'muted', text: 'No picture chosen' }));
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 12 * 1024 * 1024) return toast('That picture is too big to open (the limit is 12 MB)!', true);
      const r = await cropDialog(f, { title: 'Crop your emoji', size: 128, sizes: [64, 128, 256] });
      if (!r) return;
      picked = r.original ? { file: f, name: f.name } : { dataUrl: r.dataUrl, name: f.name };
      prev.textContent = '';
      prev.append(h('img', { src: r.original ? URL.createObjectURL(f) : r.dataUrl, alt: '', class: 'emo-big' }), h('span', { text: r.original ? 'Animated GIF, kept as it is' : 'Cropped and ready' }));
    } });
    const pickBtn = h('button', { class: 'btn', type: 'button', text: 'Choose a picture…', onclick: () => file.click() });
    const draw = () => {
      list.textContent = '';
      const mine = S.emojis.filter((e) => e.server_id === s.id);
      if (!mine.length) list.append(h('div', { class: 'muted', text: 'No custom emojis yet. Add one above!' }));
      for (const e of mine) {
        const nm = h('input', { type: 'text', value: e.name, maxlength: 32, style: 'max-width:200px', onchange: guard(async () => { await api('PATCH', '/api/emojis/' + e.id, { name: nm.value }); }) });
        list.append(h('div', { class: 'lrow' }, h('img', { src: blobUrl(e.blob_id), alt: '', style: 'width:36px;height:36px;object-fit:contain' }), h('div', { class: 'g' }, nm), e.animated ? h('span', { class: 'muted', text: 'animated' }) : null, h('button', { class: 'btn sm dng', text: 'Delete', onclick: () => confirm('Delete :' + e.name + ':?') && guard(async () => { await api('DELETE', '/api/emojis/' + e.id); draw(); })() })));
      }
    };
    const add = h('button', { class: 'btn pri', text: 'Add emoji', onclick: guard(async () => {
      if (!picked) throw new Error('Choose a picture first, then crop it!');
      const image = picked.dataUrl || (await fileToDataUrl(picked.file, 256 * 1024));
      const nm = name.value.trim() || picked.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
      await api('POST', '/api/servers/' + s.id + '/emojis', { name: nm, image });
      name.value = '';
      picked = null;
      prev.textContent = '';
      prev.append(h('span', { class: 'muted', text: 'No picture chosen' }));
      toast('Emoji added!');
      setTimeout(draw, 150);
    }) });
    el.append(h('h4', { text: 'Custom emojis' }), h('div', { class: 'muted', text: 'Everyone in the server can use these anywhere, by typing :name: in a message. Up to 100 per server.' }), h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;align-items:center' }, name, pickBtn, file, add), prev, list);
    draw();
    window.addEventListener('ph-emoji', draw, { once: true });
  }
  async function members(el, s) {
    el.append(h('h4', { text: 'Members' }));
    const f = h('div');
    el.append(f);
    if (!S.members[s.id]) await A.loadMembers(s.id);
    const draw = () => {
      f.textContent = '';
      for (const mem of S.members[s.id] || []) {
        const roleBox = h('div', { class: 'roles' });
        for (const r of s.roles.filter((x) => !x.is_default)) {
          const has = mem.role_ids.includes(r.id);
          const can = myPerm(s, P.MANAGE_ROLES) && (s.my.owner || S.admin || S.mod || r.position < Math.max(...s.roles.filter((x) => s.my.role_ids.includes(x.id)).map((x) => x.position), 0));
          roleBox.append(h('button', { class: 'btn sm', style: (has ? 'border-color:' + (r.color || 'var(--accent)') + ';' : 'opacity:.55;') + 'padding:1px 8px', disabled: !can, title: has ? 'Take this role away' : 'Give this role', text: (has ? '✓ ' : '+ ') + r.name, onclick: guard(async () => {
            const res = await api(has ? 'DELETE' : 'PUT', '/api/servers/' + s.id + '/members/' + mem.id + '/roles/' + r.id);
            mem.role_ids = res.role_ids;
            draw();
          }) }));
        }
        const acts = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' });
        if (mem.id !== S.me.id && mem.id !== s.owner_id) {
          if (myPerm(s, P.TIMEOUT)) acts.append(h('button', { class: 'btn sm', text: mem.timeout > Date.now() ? 'End time-out' : 'Time out 10 min', onclick: guard(async () => { await api('PATCH', '/api/servers/' + s.id + '/members/' + mem.id, { timeout: mem.timeout > Date.now() ? 0 : 10 }); mem.timeout = mem.timeout > Date.now() ? 0 : Date.now() + 600000; draw(); }) }));
          if (myPerm(s, P.KICK)) acts.append(h('button', { class: 'btn sm', text: 'Remove', onclick: () => confirm('Remove ' + mem.display + '?') && guard(async () => { await api('DELETE', '/api/servers/' + s.id + '/members/' + mem.id); draw(); })() }));
          if (myPerm(s, P.BAN)) acts.append(h('button', { class: 'btn sm dng', text: 'Ban', onclick: () => { const why = prompt('Why are you banning ' + mem.display + '? (optional)'); if (why !== null) guard(async () => { await api('PUT', '/api/servers/' + s.id + '/bans/' + mem.id, { reason: why }); draw(); })(); } }));
        }
        if (A.hasSM(4096) && mem.id !== S.me.id && window.PHM && window.PHM.banAccount) acts.append(h('button', { class: 'btn sm dng', text: 'Ban account…', title: 'Site admin: ban the whole account (and take over servers they own)', onclick: () => window.PHM.banAccount(mem, async (r) => { if (r && r.owned && r.owned.includes(s.name)) { s.owner_id = S.me.id; if (s.my) s.my.owner = true; } await A.loadMembers(s.id).catch(() => {}); draw(); }) }));
        f.append(h('div', { class: 'lrow', style: 'align-items:flex-start' }, avatar(mem, 'sm'), h('div', { class: 'g' }, h('b', { text: mem.nick || mem.display }), h('span', { class: 'muted', text: ' @' + mem.username + (mem.id === s.owner_id ? ' (owner)' : '') }), roleBox), acts));
      }
    };
    draw();
  }
  async function invites(el, s) {
    el.append(h('h4', { text: 'Invites' }), h('button', { class: 'btn pri sm', text: 'New invite link', onclick: () => invite(s).then(() => setTimeout(() => { el.textContent = ''; invites(el, s); }, 300)) }),
      // staff with the "Add people to servers" power can put anyone in straight away, and (with a second power) make it look like the owner invited them
      window.PHM && window.PHM.smHas && window.PHM.smHas(128) ? h('button', { class: 'btn sm', style: 'margin-left:8px', text: 'Add a person…', onclick: () => window.PHM.addPerson(null, s) }) : null);
    const list = h('div', { style: 'margin-top:10px' });
    el.append(list);
    const r = await api('GET', '/api/servers/' + s.id + '/invites').catch((e) => toast(e.message, true));
    if (!r) return;
    if (!r.invites.length) list.append(h('div', { class: 'muted', text: 'No invites yet.' }));
    for (const i of r.invites) list.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('code', { text: i.code }), h('div', { class: 'muted', text: i.uses + ' use' + (i.uses === 1 ? '' : 's') + (i.max_uses ? ' of ' + i.max_uses : '') + (i.expires ? ' · ' + (i.expires < Date.now() ? 'expired' : 'expires ' + new Date(i.expires).toLocaleDateString()) : ' · never expires') })), h('button', { class: 'btn sm', text: 'Copy', onclick: () => navigator.clipboard.writeText(location.origin + '/invite/' + i.code).then(() => toast('Copied!')) }), h('button', { class: 'btn sm dng', text: 'Delete', onclick: guard(async (e) => { await api('DELETE', '/api/invites/' + i.code); el.textContent = ''; invites(el, s); }) })));
  }
  async function bans(el, s) {
    el.append(h('h4', { text: 'Bans' }));
    const r = await api('GET', '/api/servers/' + s.id + '/bans').catch((e) => toast(e.message, true));
    if (!r) return;
    if (!r.bans.length) el.append(h('div', { class: 'muted', text: 'Nobody is banned.' }));
    for (const b of r.bans) el.append(h('div', { class: 'lrow' }, avatar(b.user, 'sm'), h('div', { class: 'g' }, h('b', { text: b.user.display }), h('div', { class: 'muted', text: b.reason || 'No reason given' })), h('button', { class: 'btn sm', text: 'Unban', onclick: guard(async () => { await api('DELETE', '/api/servers/' + s.id + '/bans/' + b.user.id); el.textContent = ''; bans(el, s); }) })));
  }
  async function audit(el, s) {
    el.append(h('h4', { text: 'Audit log' }));
    const r = await api('GET', '/api/servers/' + s.id + '/audit').catch((e) => toast(e.message, true));
    if (!r) return;
    const NICE = { server_update: 'changed the server', channel_create: 'made a channel', channel_update: 'changed a channel', channel_delete: 'deleted a channel', role_create: 'made a role', role_update: 'changed a role', role_delete: 'deleted a role', role_give: 'gave a role', role_take: 'took a role', kick: 'removed a member', ban: 'banned a member', unban: 'unbanned a member', timeout: 'timed out a member', timeout_end: 'ended a time-out', emoji_create: 'added an emoji', emoji_delete: 'deleted an emoji', invite_create: 'made an invite', message_delete: "deleted someone's message", server_create: 'created the server', owner_transfer: 'gave the server to someone' };
    for (const e of r.entries) el.append(h('div', { class: 'lrow' }, avatar(e.actor, 'sm'), h('div', { class: 'g' }, h('b', { text: e.actor.display }), ' ' + (NICE[e.action] || e.action) + (e.target ? ' · ' + e.target : '') + (e.detail ? ' (' + e.detail + ')' : '')), h('span', { class: 'muted', text: A.dateStr(e.created) })));
  }

  // ---------- profile card ----------
  // Profile cards open at once: from what the page already knows (a skeleton fills the rest), or from a recent copy, while the server's answer
  // loads in the background and slides in. The cooler pop-up animation is in style.css (.prof-in).
  const profCache = new Map();   // id -> { r, t }
  function localUser(id, serverId) {
    let u = id === S.me.id ? S.me : null;
    if (!u && serverId) u = (S.members[serverId] || []).find((x) => x.id === id) || null;
    if (!u) for (const list of Object.values(S.msgs || {})) { const m = list.find((x) => x.author && x.author.id === id); if (m) { u = m.author; break; } }
    if (!u) { const f = (S.friends || []).find((x) => x.user && x.user.id === id); if (f) u = f.user; }
    if (!u) for (const c of S.dms || []) { const m = (c.members || []).find((x) => x.id === id); if (m) { u = m; break; } }
    return u ? { id, username: u.username, display: u.display || u.username, color: u.color, avatar: u.avatar || null, banner: u.banner || null, created: null, bio: u.bio || null, status_text: u.status_text || null, pronouns: u.pronouns || null } : null;
  }
  async function profile(id, anchor, serverId) {
    const hit = profCache.get(id);
    const fresh = !!hit && Date.now() - hit.t < 60000;
    const req = fresh ? Promise.resolve(hit.r) : api('GET', '/api/users/' + id).then((r) => { profCache.set(id, { r, t: Date.now() }); return r; });
    req.catch(() => {});
    let first = hit ? hit.r : null;
    if (!first) {
      const u = localUser(id, serverId);
      if (!u) {
        try { first = await req; } catch (e) { return toast(e.message, true); }
      } else first = { user: u, partial: true, note: '', friend_state: null };
    }
    A.closePop();
    const card = buildProfile(first, id, serverId, !!first.partial);
    A.place(card, anchor);
    if (anchor && anchor.getBoundingClientRect) {
      const c = card.getBoundingClientRect(), r = anchor.getBoundingClientRect();
      card.style.setProperty('--ox', Math.max(0, Math.min(c.width, r.left + r.width / 2 - c.left)) + 'px');
      card.style.setProperty('--oy', (r.top > c.top ? '100%' : '0%'));
    }
    [...card.querySelector('.in').children].forEach((el, i) => el.style.setProperty('--i', i));
    card.classList.add('prof-in');
    if (first.partial || !fresh) {
      req.then((r) => {
        if (!card.isConnected) return;
        if (!first.partial && JSON.stringify(r) === JSON.stringify(first)) return;
        const n = buildProfile(r, id, serverId, false);
        card.classList.remove('prof-in');
        card.classList.add('prof-fill');
        card.replaceChildren(...n.childNodes);
      }).catch((e) => { if (first.partial && card.isConnected) { A.closePop(); toast(e.message, true); } });
    }
  }
  function buildProfile(r, id, serverId, partial) {
    const u = r.user;
    const mem = serverId && (S.members[serverId] || []).find((x) => x.id === id);
    const s = serverId && srv(serverId);
    const card = h('div', { class: 'pop prof' }, h('div', { class: 'ban', style: 'background:' + (u.banner || u.color) }), h('div', { class: 'in' }, avatar(u, '', S.me.id === id ? 'online' : (S.status || {})[id] || (mem && mem.status) || 'offline'), h('h3', { style: 'margin:8px 0 0', text: (mem && mem.nick) || u.display }), h('div', { class: 'muted', text: '@' + u.username + (u.pronouns ? ' · ' + u.pronouns : '') }), u.status_text ? h('div', {}, A.rich(u.status_text)) : null, u.bio ? h('p', { style: 'white-space:pre-wrap;margin:8px 0' }, A.rich(u.bio, true)) : null));
    const inn = card.querySelector('.in');
    {
      const bw = window.PHBG && window.PHBG.row(id);
      const hn0 = card.querySelector('h3');
      if (bw && hn0) hn0.after(bw);
    }
    if (mem && s) {
      const rs = s.roles.filter((x) => mem.role_ids.includes(x.id));
      if (rs.length) inn.append(h('div', { class: 'roles' }, rs.map((x) => h('span', {}, h('i', { class: 'swatch', style: 'background:' + swatchBg(x) }), A.styleName(h('span', { text: x.name }), x), x.icon ? A.roleIconEl(x.icon) : null))));
      const top = A.topStyled(serverId, id);
      const hn = card.querySelector('h3');
      if (top && hn) A.styleName(hn, top);
    }
    {
      const sk = id === S.me.id ? (S.status[id] || S.settings.status || 'online') : (S.status || {})[id] || (mem && mem.status) || 'offline';
      const sd = A.STATUS[sk] || A.STATUS.offline;
      inn.append(h('div', { class: 'stline', style: '--stc:' + sd.c }, h('i', {}, ico(sd.i)), sd.n));
    }
    if (partial) inn.append(h('div', { class: 'sk-line', style: 'width:70%' }), h('div', { class: 'sk-line', style: 'width:45%' }));
    else inn.append(h('div', { class: 'muted', style: 'font-size:12px', text: 'Joined Phosphor ' + new Date(u.created).toLocaleDateString() }));
    if (id === S.me.id) inn.append(h('div', { style: 'display:flex;gap:8px;margin-top:12px' }, h('button', { class: 'btn pri sm', type: 'button', text: 'Edit profile', onclick: () => { A.closePop(); userSettings(); } })));
    if (id !== S.me.id && !partial) {
      const note = h('textarea', { rows: 2, maxlength: 300, class: 'pnote', placeholder: 'Click to add a private note (only you see it)' });
      note.value = r.note || '';
      note.addEventListener('blur', () => { if (note.value !== (r.note || '')) { r.note = note.value; api('PUT', '/api/notes/' + id, { note: note.value }).catch((e) => toast(e.message, true)); } });
      inn.append(h('label', { class: 'f', style: 'margin-top:10px', text: 'Note' }), note);
    }
    if (id !== S.me.id && partial) inn.append(h('div', { style: 'display:flex;gap:6px;margin-top:10px' }, h('button', { class: 'btn pri sm', text: 'Message', onclick: () => { A.closePop(); A.messageUser(id).catch((e) => toast(e.message, true)); } })));
    if (id !== S.me.id && !partial) {
      const row = h('div', { style: 'display:flex;gap:6px;margin-top:10px;flex-wrap:wrap' }, h('button', { class: 'btn pri sm', text: 'Message', onclick: () => { A.closePop(); A.messageUser(id).catch((e) => toast(e.message, true)); } }));
      const fs = r.friend_state;
      if (!fs) row.append(h('button', { class: 'btn sm', text: 'Add friend', onclick: guard(async () => { await api('POST', '/api/friends', { user: id, action: 'add' }); A.closePop(); toast('Friend request sent!'); }) }));
      else if (fs === 'incoming') row.append(h('button', { class: 'btn sm', text: 'Accept request', onclick: guard(async () => { await api('POST', '/api/friends', { user: id, action: 'add' }); A.closePop(); }) }));
      else if (fs === 'friends') row.append(h('span', { class: 'muted', text: 'Friends ✓' }));
      if (window.PHM && window.PHM.canModerate(s || null, id)) row.append(h('button', { class: 'btn sm', type: 'button', title: 'Roles, time-out, warnings, ban and more', onclick: () => { A.closePop(); window.PHM.modView(s || null, { id, display: (mem && mem.nick) || u.display, username: u.username, color: u.color, avatar: u.avatar }, mem || null); } }, ico('r_shield'), 'Moderation view'));
      row.append(h('button', { class: 'btn sm', text: fs === 'blocked' ? 'Unblock' : 'Block', onclick: guard(async () => { await api('POST', '/api/friends', { user: id, action: fs === 'blocked' ? 'unblock' : 'block' }); A.closePop(); }) }));
      row.append(h('button', { class: 'btn sm', type: 'button', title: 'Add this person to your Favorites', text: 'Add to Favorites', onclick: (e) => window.PHF && window.PHF.pick(e, 'user', id) }));
      row.append(h('button', { class: 'btn sm', title: 'Report this person', text: 'Report', onclick: () => { A.closePop(); window.PHM.report('user', id, { label: u.display, server_id: serverId || undefined }); } }));
      inn.append(row);
    }
    return card;
  }
  // ---------- the .kd viewer: read a Keydown document right in Phosphor ----------
  async function kdViewer(f) {
    const box = h('div', { class: 'kdv kd-out-wrap' }, h('div', { class: 'muted', text: 'Opening ' + f.name + '…' }));
    let text = '';
    const foot = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;width:100%' },
      h('button', { class: 'btn sm', type: 'button', text: 'Copy text', onclick: () => navigator.clipboard.writeText(text).then(() => toast('Copied!')) }),
      h('a', { class: 'btn sm', href: blobUrl(f.id), download: f.name, text: 'Download' }),
      h('button', { class: 'btn pri sm', type: 'button', text: 'Open in Writeout…', onclick: () => radiiOpen(f) }));
    const m = modal(f.name, box, foot, 'mv-modal kdv-modal');
    try {
      const r = await fetch(blobUrl(f.id));
      if (!r.ok) throw new Error('Could not open that file!');
      text = await r.text();
      // the settings lines at the top ({{size=..}} and friends) are for the editor, not for reading
      const shown = text.replace(/^(?:\s*\{\{[^}\n]*\}\}[ \t]*\n)+/, '');
      box.textContent = '';
      const out = window.KdLite ? await window.KdLite.render(shown) : h('pre', { text: shown });
      box.append(out);
    } catch (e) { box.textContent = ''; box.append(h('div', { class: 'muted', text: e.message || 'Could not open that file!' })); }
  }
  function addFriend() {
    const q = h('input', { type: 'search', placeholder: 'Search by username…', 'aria-label': 'Search people' });
    const list = h('div', { style: 'margin-top:8px' });
    let t = 0;
    q.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(guard(async () => {
        list.textContent = '';
        if (q.value.trim().length < 2) return;
        const r = await api('GET', '/api/find?q=' + encodeURIComponent(q.value.trim()));
        if (!r.users.length) list.append(h('div', { class: 'muted', text: 'Nobody found.' }));
        for (const u of r.users) list.append(h('div', { class: 'lrow' }, avatar(u, 'sm'), h('div', { class: 'g' }, h('b', { text: u.display }), h('span', { class: 'muted', text: ' @' + u.username })), h('button', { class: 'btn sm', text: 'Add friend', onclick: guard(async (e) => { await api('POST', '/api/friends', { user: u.id, action: 'add' }); toast('Friend request sent!'); }) }), h('button', { class: 'btn sm', text: 'Message', onclick: () => { m.close(); A.messageUser(u.id).catch((x) => toast(x.message, true)); } })));
      }), 300);
    });
    const m = modal('Add a friend', h('div', {}, q, list));
    q.focus();
  }
  function newDm() {
    const q = h('input', { type: 'search', placeholder: 'Find people to message…', 'aria-label': 'Find people' });
    const list = h('div', { style: 'margin-top:8px' });
    const chosen = new Map();
    const chips = h('div', { class: 'pend' });
    const go = h('button', { class: 'btn pri', text: 'Start chat', onclick: guard(async () => {
      if (!chosen.size) throw new Error('Pick at least one person!');
      const r = await api('POST', '/api/dms', { users: [...chosen.keys()] });
      m.close();
      if (!S.dms.some((c) => c.id === r.channel.id)) S.dms.unshift(r.channel);
      A.openChannel(r.channel.id);
    }) });
    const drawChips = () => { chips.textContent = ''; for (const [id, u] of chosen) chips.append(h('span', { class: 'chip' }, u.display, h('button', { class: 'ib', style: 'width:20px;height:20px', onclick: () => { chosen.delete(id); drawChips(); } }, ico('x')))); };
    const show = (users) => {
      list.textContent = '';
      for (const u of users) list.append(h('button', { class: 'mem', onclick: () => { chosen.size < 9 && chosen.set(u.id, u); drawChips(); } }, avatar(u, 'sm'), h('span', { class: 'nm', text: u.display + '  @' + u.username })));
    };
    show(S.friends.filter((f) => f.state === 'friends').map((f) => f.user));
    let t = 0;
    q.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(guard(async () => {
        if (q.value.trim().length < 2) return show(S.friends.filter((f) => f.state === 'friends').map((f) => f.user));
        show((await api('GET', '/api/find?q=' + encodeURIComponent(q.value.trim()))).users);
      }), 300);
    });
    const m = modal('New message', h('div', {}, h('div', { class: 'muted', text: 'Pick one person for a direct message, or several for a group chat.' }), q, chips, list), go);
    q.focus();
  }

  // ---------- polls, threads, quick switcher ----------
  function pollDialog(ch) {
    const q = h('input', { type: 'text', maxlength: 200, placeholder: 'What do you want to ask?' });
    const opts = h('div');
    const inputs = [];
    const addOpt = () => { if (inputs.length >= 10) return; const i = h('input', { type: 'text', maxlength: 80, placeholder: 'Answer ' + (inputs.length + 1), style: 'margin-top:6px' }); inputs.push(i); opts.append(i); };
    addOpt(); addOpt();
    const kind = h('select', {}, ...[['choice', 'A poll with answers'], ['yesno', 'Yes or no (thumbs up or down)'], ['stars', 'Star rating']].map(([v, l]) => h('option', { value: v, text: l })));
    const starN = h('select', {}, ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => h('option', { value: n, text: n + ' stars', selected: n === 5 })));
    const multi = h('input', { type: 'checkbox', style: 'width:auto' });
    const dur = h('select', {}, ...[[0, 'Never ends'], [1, '1 hour'], [24, '1 day'], [72, '3 days'], [168, '1 week']].map(([v, l]) => h('option', { value: v, text: l })));
    const choiceBox = h('div', {}, h('label', { class: 'f', text: 'Answers' }), opts, h('button', { class: 'btn sm', style: 'margin-top:8px', text: '+ Add an answer', onclick: addOpt }), h('label', { class: 'perm', style: 'margin-top:12px' }, multi, h('span', { text: 'Let people pick more than one answer' })));
    const starBox = h('div', { class: 'hide' }, ...field('How many stars?', starN));
    const sync = () => { choiceBox.classList.toggle('hide', kind.value !== 'choice'); starBox.classList.toggle('hide', kind.value !== 'stars'); };
    kind.addEventListener('change', sync);
    const m = modal('Create a poll', h('div', {}, ...field('Kind of poll', kind), ...field('Question', q), choiceBox, starBox, ...field('Ends', dur)), h('button', { class: 'btn pri', text: 'Create poll', onclick: guard(async () => {
      await api('POST', '/api/channels/' + ch.id + '/polls', { kind: kind.value, question: q.value, options: inputs.map((i) => i.value), multi: multi.checked, stars: Number(starN.value), hours: Number(dur.value) });
      m.close();
    }) }));
    q.focus();
  }
  function threadDialog(msg) {
    const name = h('input', { type: 'text', maxlength: 60, value: msg.content.replace(/<[^>]+>/g, '').slice(0, 50) || 'Thread' });
    const go = guard(async () => {
      const r = await api('POST', '/api/messages/' + msg.id + '/thread', { name: name.value });
      m.close();
      const s = A.curServer();
      if (s && !s.channels.some((c) => c.id === r.channel.id)) s.channels.push(r.channel);
      A.openChannel(r.channel.id);
    });
    name.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    const m = modal('Start a thread', h('div', {}, h('div', { class: 'muted', text: 'Threads keep a side conversation about one message together. Everyone who can see this channel can join.' }), ...field('Thread name', name)), h('button', { class: 'btn pri', text: 'Create thread', onclick: go }));
    name.focus();
    name.select();
  }
  function quickSwitch() {
    const q = h('input', { type: 'text', placeholder: 'Where would you like to go?', 'aria-label': 'Jump to' });
    const list = h('div', { style: 'margin-top:8px;max-height:50vh;overflow-y:auto' });
    const items = [];
    for (const s of S.servers) {
      items.push({ t: s.name, sub: 'Server', icon: 'users', run: () => A.openServer(s.id) });
      for (const c of s.channels) if (c.type !== 'voice') items.push({ t: (c.type === 'thread' ? '' : '#') + c.name, sub: s.name, icon: c.type === 'thread' ? 'forum' : 'hash', run: () => A.openChannel(c.id) });
    }
    for (const c of S.dms) {
      const others = c.members.filter((x) => x.id !== S.me.id);
      items.push({ t: c.type === 'group' ? c.name || others.map((o) => o.display).join(', ') : (others[0] || S.me).display, sub: 'Direct message', icon: 'user', run: () => A.openChannel(c.id) });
    }
    let sel = 0;
    let shown = [];
    const draw = () => {
      const term = q.value.trim().toLowerCase().replace(/^[#@]/, '');
      shown = items.filter((i) => !term || i.t.toLowerCase().replace(/^#/, '').includes(term) || i.sub.toLowerCase().includes(term)).sort((a, b) => (a.t.toLowerCase().replace(/^#/, '').startsWith(term) ? 0 : 1) - (b.t.toLowerCase().replace(/^#/, '').startsWith(term) ? 0 : 1)).slice(0, 12);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      list.textContent = '';
      shown.forEach((i, n) => list.append(h('button', { class: 'ch' + (n === sel ? ' on' : ''), onclick: () => { m.close(); i.run(); } }, h('span', { class: 'hash' }, ico(i.icon)), h('span', { class: 'nm', text: i.t }), h('span', { class: 'muted', style: 'font-size:12px', text: i.sub }))));
      if (!shown.length) list.append(h('div', { class: 'muted', style: 'padding:8px', text: 'No matches.' }));
    };
    q.addEventListener('input', () => { sel = 0; draw(); });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + shown.length - 1) % Math.max(1, shown.length); draw(); }
      else if (e.key === 'Enter' && shown[sel]) { m.close(); shown[sel].run(); }
    });
    const m = modal('Quick switcher', h('div', {}, q, list));
    m.el.style.width = 'min(520px,100%)';
    draw();
    q.focus();
  }

  // ---------- your own settings ----------
  function userSettings() {
    const tabs = [['profile', 'My profile'], ['look', 'Appearance'], ['notify', 'Notifications'], ['security', 'Security'], ['about', 'About and credits'], ...(S.admin || S.mod ? [['admin', S.admin ? 'Admin' : 'Site mod']] : [])];
    let cur = 'profile';
    const nav = h('nav');
    const pane = h('div', { class: 'pane' });
    const draw = () => {
      nav.textContent = '';
      for (const [k, l] of tabs) nav.append(h('button', { class: cur === k ? 'on' : '', text: l, onclick: () => { cur = k; draw(); } }));
      nav.append(h('button', { text: 'Switch account', onclick: () => { m.close(); switchAccounts(); } }));
      nav.append(h('button', { style: 'color:var(--danger)', text: 'Sign out', onclick: guard(async () => { await api('POST', '/api/logout'); m.close(); S.me = null; A.closeSocket(); location.href = '/'; }) }));
      pane.textContent = '';
      ({ profile: pProfile, look: pLook, notify: pNotify, security: pSecurity, about: pAbout, admin: pAdmin })[cur](pane);
    };
    const m = modal('Settings', h('div', { class: 'sgrid' }, nav, pane), null, 'wide');
    m.redraw = () => draw();
    m.el.querySelector('.mb2').style.cssText = 'padding:0;display:flex;flex-direction:column;flex:1;min-height:0';
    draw();
  }
  // saved profile pictures: keep the ones you like, tap one to wear it again
  function picShelf() {
    const box = h('div', { class: 'pic-shelf' });
    const draw = (r) => {
      box.textContent = '';
      box.append(h('div', { class: 'pic-head' }, h('b', { text: 'My pictures' }), h('span', { class: 'm', text: r.pics.length + ' of ' + r.max + ' saved' })));
      const row = h('div', { class: 'pic-row' });
      for (const p of r.pics) {
        row.append(h('div', { class: 'pic' + (p.current ? ' on' : '') },
          h('button', { type: 'button', class: 'pic-b', title: p.current ? 'You are wearing this one' : 'Use this picture', onclick: async () => { if (p.current) return; try { const m = await api('POST', '/api/me/pictures/' + p.id + '/use'); Object.assign(S.me, m.me); A.render(); draw(await api('GET', '/api/me/pictures')); toast('Switched!'); } catch (x) { toast(x.message, true); } } }, h('img', { src: blobUrl(p.blob), alt: '' })),
          h('button', { type: 'button', class: 'pic-x', title: 'Delete from my pictures', text: '×', onclick: async () => { try { draw(await api('DELETE', '/api/me/pictures/' + p.id)); } catch (x) { toast(x.message, true); } } })));
      }
      if (!r.pics.length) row.append(h('span', { class: 'm', text: 'Nothing saved yet. Save your current picture or add some!' }));
      box.append(row);
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: async (e) => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { const v = await cropped(f, 'Crop a picture to keep', 256 * 1024, 256, [128, 256, 512], true); if (v === null) return; draw(await api('POST', '/api/me/pictures', { data: v })); toast('Saved!'); } catch (x) { toast(x.message, true); }
      } });
      box.append(h('div', { class: 'pic-act' },
        h('button', { class: 'btn sm', type: 'button', text: 'Save my current picture', onclick: async () => { try { draw(await api('POST', '/api/me/pictures', { current: true })); toast('Saved!'); } catch (x) { toast(x.message, true); } } }), ' ',
        h('button', { class: 'btn sm', type: 'button', text: 'Add a picture…', onclick: () => file.click() }), file));
    };
    api('GET', '/api/me/pictures').then(draw).catch(() => {});
    return box;
  }
  function pProfile(el) {
    const u = S.me;
    const dn = h('input', { type: 'text', maxlength: 32, value: u.display });
    const st = h('input', { type: 'text', maxlength: 120, value: A.tokensToText(u.status_text), placeholder: 'What are you up to? (:emoji: and @name work)' });
    const DURS = [['30', '30 minutes'], ['60', '1 hour'], ['240', '4 hours'], ['today', 'Today'], ['1440', '1 day'], ['10080', '1 week'], ['0', 'Do not clear']];
    const dur = h('select', {}, ...DURS.map(([v, l]) => h('option', { value: v, text: l })));
    dur.value = '60';
    const mins = (v) => { if (v === 'today') { const n = new Date(), e = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1); return Math.max(1, Math.round((e - n) / 60000)); } return Number(v); };
    let durTouched = false; dur.addEventListener('change', () => { durTouched = true; });
    const left = u.status_text && u.status_until ? Math.max(0, Math.round((u.status_until - Date.now()) / 60000)) : null;
    const durHint = h('div', { class: 'muted', style: 'font-size:12px;margin:4px 0 8px', text: u.status_text ? (u.status_until ? (left > 90 ? 'Your status clears in about ' + Math.round(left / 60) + ' hours.' : 'Your status clears in ' + left + ' minute' + (left === 1 ? '' : 's') + '.') : 'Your status stays until you change it.') : 'A status goes away by itself, so it never gets stale!' });
    const mine = S.servers.filter((x) => x.tag);
    const tagSel = h('select', {}, h('option', { value: '', text: 'No tag' }), ...mine.map((x) => h('option', { value: x.id, text: x.name + ' (' + x.tag + ')' })));
    tagSel.value = u.tag_server && mine.some((x) => x.id === u.tag_server) ? String(u.tag_server) : '';
    const pron = h('input', { type: 'text', maxlength: 24, value: u.pronouns || '', placeholder: 'they/them' });
    const bio = h('textarea', { rows: 3, maxlength: 400, placeholder: 'Tell people about you. :emoji: and @name work here!' });
    bio.value = A.tokensToText(u.bio);
    const color = h('input', { type: 'color', value: u.color, style: 'width:60px;padding:2px;height:36px' });
    const banner = h('input', { type: 'color', value: u.banner || u.color, style: 'width:60px;padding:2px;height:36px' });
    const av = imagePick(u.avatar, 'Change picture', 256 * 1024, true, 'Crop your profile picture');
    el.append(h('h4', { text: 'My profile' }), av.el, picShelf(), ...field('Display name', dn), ...field('Status', st), ...field('Clear my status after', dur), durHint, ...field('Server tag (shown after your name)', tagSel), h('div', { class: 'muted', style: 'font-size:12px;margin:4px 0 8px', text: mine.length ? 'Servers you are in can hand out a tag. Pick one to wear!' : 'None of your servers has a tag yet. Server managers can make one in Server settings > Overview!' }), ...field('Pronouns', pron), ...field('About me', bio), ...field('Name color', color), ...field('Profile banner color', banner), h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn pri', text: 'Save', onclick: guard(async () => {
      const body = { display: dn.value, pronouns: pron.value, bio: A.profileToTokens(bio.value), color: color.value, banner: banner.value };
      // a status that did not change keeps its running timer; a new one (or a new time) starts a fresh one
      const newStatus = A.profileToTokens(st.value);
      if (newStatus !== (u.status_text || '') || durTouched) { body.status_text = newStatus; body.status_for = mins(dur.value); }
      if (av.value !== undefined) body.avatar = av.value;
      if ((tagSel.value || '') !== (u.tag_server ? String(u.tag_server) : '')) { const tr = await api('PUT', '/api/me/tag', { server_id: tagSel.value ? Number(tagSel.value) : null }); u.tag_server = tr.tag_server; }
      const r = await api('PATCH', '/api/me', body);
      Object.assign(S.me, r.me);
      A.render();
      toast('Saved!');
    }) })));
  }
  function pLook(el) {
    const save = (k, v) => { S.settings[k] = v; api('PUT', '/api/settings', { [k]: v }).catch(() => {}); };
    const mine = () => A.getThemes();
    const theme = h('select', { onchange: (e) => { save('theme', e.target.value); A.applyTheme(); drawTools(); } });
    const tools = h('div', { class: 'th-row' });
    const saveThemes = (list) => save('themes', JSON.stringify(list.map(({ id, n, c, a, s, m, k, g, tr }) => ({ id, n, c, a, s, m, k, g, tr }))));
    const fillTheme = () => {
      theme.textContent = '';
      theme.append(h('option', { value: 'poolside', text: 'Poolside Dark' }), h('option', { value: 'dark', text: 'Classic dark' }), h('option', { value: 'light', text: 'Light' }), h('option', { value: 'auto', text: 'Match my device' }));
      const calm = h('optgroup', { label: 'Calm themes (quiet, neutral)' });
      for (const t of A.THEME_BUILTIN) calm.append(h('option', { value: 'custom:' + t.id, text: t.n }));
      theme.append(calm);
      if (mine().length) { const g = h('optgroup', { label: 'My themes' }); for (const t of mine()) g.append(h('option', { value: 'custom:' + t.id, text: t.n })); theme.append(g); }
      const cur = S.settings.theme || 'poolside';
      theme.value = [...theme.options].some((o) => o.value === cur) ? cur : 'poolside';
    };
    const rid = () => 't' + Math.random().toString(36).slice(2, 9);
    // the theme editor: five colors, a moving background and a speed, shown live on the whole page while you edit
    function themeEditor(existing, base) {
      if (!existing && mine().length >= 6) return toast('You can keep up to 6 themes. Delete one first!', true);
      const first = A.THEME_PRESETS[0];
      const src = existing || base;
      const t = src ? { ...src, c: [...src.c], tr: [...(src.tr || [0, 0, 0, 0, 0])], id: existing ? existing.id : '' } : { id: '', n: first.n.replace(' (calm)', ''), c: [...first.c], a: first.a, s: first.s, m: first.m || 'bouncy', k: first.k || 0, g: 0, tr: [0, 0, 0, 0, 0] };
      let saved = false;
      const preview = () => { const c = A.cleanTheme({ ...t, id: 'preview1' }); if (c) A.paintTheme(c); };
      const name = h('input', { type: 'text', maxlength: 24, value: t.n, oninput: (e) => { t.n = e.target.value; } });
      const labels = ['Background', 'Panels', 'Text', 'Accent', 'Highlight'];
      const inputs = labels.map((l, i) => h('input', { type: 'color', value: t.c[i], oninput: (e) => { t.c[i] = e.target.value; preview(); }, onchange: (e) => { t.c[i] = e.target.value; preview(); } }));
      const mo = h('select', { onchange: (e) => { t.m = e.target.value; preview(); } }, ...A.THEME_MOTION.map(([v, l]) => h('option', { value: v, text: l })));
      const kBox = h('input', { type: 'checkbox', checked: !!t.k, style: 'width:auto', onchange: (e) => { t.k = e.target.checked ? 1 : 0; preview(); } });
      // frosted glass: a soft inner glow with no offset in the color of each panel's outline, plus a blur behind see-through panels
      const gBox = h('input', { type: 'checkbox', checked: !!t.g, style: 'width:auto', onchange: (e) => { t.g = e.target.checked ? 1 : 0; preview(); } });
      // see-through areas: 0 is solid, higher shows more of the background behind the panel
      const trVals = A.THEME_TR.map(() => h('span', { class: 'muted', style: 'min-width:34px;text-align:right;font-size:12px' }));
      const trIn = A.THEME_TR.map(([label], i) => h('input', { type: 'range', min: 0, max: 80, step: 5, value: (t.tr && t.tr[i]) || 0, style: 'flex:1;min-width:0', oninput: (e) => { t.tr[i] = Number(e.target.value); trVals[i].textContent = t.tr[i] + '%'; preview(); } }));
      const sync = () => { mo.value = t.m || 'bouncy'; kBox.checked = !!t.k; gBox.checked = !!t.g; inputs.forEach((inp, i) => { inp.value = t.c[i]; }); trIn.forEach((r, i) => { r.value = (t.tr && t.tr[i]) || 0; trVals[i].textContent = ((t.tr && t.tr[i]) || 0) + '%'; }); };
      const start = h('select', { onchange: (e) => { const p = A.THEME_PRESETS[Number(e.target.value)]; if (!p) return; t.c = [...p.c]; t.a = p.a; t.s = p.s; t.m = p.m || 'bouncy'; t.k = p.k || 0; t.g = p.g || 0; t.tr = [...(p.tr || [0, 0, 0, 0, 0])]; if (!existing) { t.n = p.n; name.value = p.n; } sync(); preview(); } }, h('option', { value: '', text: 'Pick a starting point…' }), ...A.THEME_PRESETS.map((p, i) => h('option', { value: String(i), text: p.n })));
      sync();
      const body = h('div', {}, ...field('Name', name), ...field('Start from', start),
        h('div', { class: 'th-grid' }, ...labels.map((l, i) => h('label', {}, l, inputs[i]))),
        h('div', { class: 'th-grid' }, h('label', {}, 'Animation style (how the app moves)', mo)),
        h('label', { class: 'perm', style: 'display:flex;gap:10px;align-items:flex-start;margin:10px 0' }, gBox, h('span', {}, h('b', { text: 'Frosted glass' }), h('div', { class: 'muted', style: 'font-size:12px', text: 'Panels get a soft inner glow (no offset) in the color of their outline, and see-through panels blur what is behind them.' }))),
        h('h4', { text: 'Transparent UI', style: 'margin:12px 0 4px' }),
        h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:6px', text: '0% is solid. Higher shows more of the background behind that part.' }),
        ...A.THEME_TR.map(([label], i) => h('div', { style: 'display:flex;align-items:center;gap:10px;margin:4px 0' }, h('span', { style: 'flex:0 0 190px;font-size:13px', text: label }), trIn[i], trVals[i])),
        h('div', { class: 'muted', style: 'font-size:12px', text: 'You see every change on the whole page right away. Cancel puts your old look back! Every theme is CC0 (public domain): a look belongs to everybody.' }));
      const m = modal(existing ? 'Edit theme' : 'Make a theme', body, h('div', { style: 'display:flex;gap:8px;justify-content:flex-end;width:100%' },
        h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => m.close() }),
        h('button', { class: 'btn pri', type: 'button', text: 'Save theme', onclick: () => {
          const c = A.cleanTheme({ ...t, id: existing ? existing.id : rid() });
          if (!c) return toast('Those colors are not valid!', true);
          const list = mine().filter((x) => x.id !== c.id);
          list.push(c);
          saveThemes(list);
          save('theme', 'custom:' + c.id);
          saved = true;
          A.applyTheme();
          m.close();
          drawTools();
          toast('Theme saved!');
        } })));
      preview();
      // however the editor closes (Cancel, the X, outside, Escape) an unsaved preview goes away
      const obs = new MutationObserver(() => { if (!m.bg.isConnected) { obs.disconnect(); if (!saved) A.applyTheme(); } });
      obs.observe(document.body, { childList: true });
    }
    const drawTools = () => {
      fillTheme();
      tools.textContent = '';
      const cur = S.settings.theme || '';
      const t = /^custom:/.test(cur) ? mine().find((x) => x.id === cur.slice(7)) : null;
      const built = /^custom:/.test(cur) ? A.THEME_BUILTIN.find((x) => x.id === cur.slice(7)) : null;
      tools.append(h('button', { class: 'btn sm', type: 'button', text: 'Make a theme…', onclick: () => themeEditor(null) }),
        h('button', { class: 'btn sm', type: 'button', text: 'Import a theme code…', onclick: () => {
          const code = prompt('Paste a theme code from a friend:');
          if (!code) return;
          const c = A.themeFromCode(code);
          if (!c) return toast('That does not look like a theme code!', true);
          if (mine().length >= 6) return toast('You can keep up to 6 themes. Delete one first!', true);
          c.id = rid();
          saveThemes([...mine(), c]);
          save('theme', 'custom:' + c.id);
          A.applyTheme();
          drawTools();
          toast('Theme added: ' + c.n + '!');
        } }));
      if (built) tools.append(h('button', { class: 'btn sm', type: 'button', text: 'Make my own from this…', onclick: () => themeEditor(null, { ...A.cleanTheme(built), n: built.n.replace(' (light)', '') + ' (mine)', builtin: 0 }) }));
      if (t) tools.append(h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: () => themeEditor(t) }),
        h('button', { class: 'btn sm', type: 'button', text: 'Copy theme code', onclick: () => navigator.clipboard.writeText(A.themeCode(t)).then(() => toast('Theme code copied! Send it to a friend!'), () => toast('Could not copy!', true)) }),
        h('button', { class: 'btn sm dng', type: 'button', text: 'Delete', onclick: () => { if (!confirm('Delete the theme ' + t.n + '?')) return; saveThemes(mine().filter((x) => x.id !== t.id)); save('theme', 'poolside'); A.applyTheme(); drawTools(); } }));
    };
    drawTools();
    const stBox = h('div', { class: 'stpick' });
    const drawStatus = () => {
      stBox.textContent = '';
      const cur = S.settings.status || 'online';
      for (const k of A.STATUS_LIST) {
        const d = A.STATUS[k];
        stBox.append(h('button', { type: 'button', class: 'stpick-btn' + (cur === k ? ' on' : ''), style: '--stc:' + d.c, onclick: () => { window.PH.setStatus(k); drawStatus(); } },
          h('span', { class: 'stpick-ic' }, ico(d.i)), h('span', { class: 'stpick-t' }, h('b', { text: d.n }), h('span', { text: d.d }))));
      }
    };
    drawStatus();
    const st = stBox;
    const motion = h('select', { onchange: (e) => { save('motion', e.target.value); A.applyTheme(); } }, ...A.THEME_MOTION.map(([v, l]) => h('option', { value: v, text: l })));
    motion.value = S.settings.motion || 'bouncy';
    const dens = h('select', { onchange: (e) => { save('density', e.target.value); A.applyTheme(); } }, h('option', { value: 'cozy', text: 'Cozy (with pictures)' }), h('option', { value: 'compact', text: 'Compact' }));
    dens.value = S.settings.density === 'compact' ? 'compact' : 'cozy';
    const fs = h('input', { type: 'range', min: 12, max: 20, step: 1, value: Number(S.settings.fontsize) || 16, style: 'padding:0', oninput: (e) => { S.settings.fontsize = e.target.value; A.applyTheme(); }, onchange: (e) => save('fontsize', e.target.value) });
    // live previews: the animation loops, the display shows both layouts, the font size shows real text at that size
    const moP = h('div', { class: 'mo-prev go', 'data-motion': motion.value }, h('div', { class: 'mo-msg' }, h('span', { class: 'mo-av' }), 'Hi, a message slides in!'), h('span', { class: 'mo-chip', text: 'Pop' }), h('span', { class: 'mo-dot' }), h('span', { class: 'mo-note', text: 'Loops so you can compare' }));
    const loop = setInterval(() => {
      if (!moP.isConnected) { clearInterval(loop); return; }
      moP.classList.remove('go'); void moP.offsetWidth; moP.classList.add('go');
    }, 2200);
    motion.addEventListener('change', () => { moP.dataset.motion = motion.value; moP.classList.remove('go'); void moP.offsetWidth; moP.classList.add('go'); });
    const dnP = h('div', { class: 'dn-prev', 'data-d': dens.value }, ...[['Ada', 'Hello there!', '10:01'], ['Ada', 'This is how messages look.', '10:02'], ['Sam', 'Looks good to me!', '10:03']].map(([n, t, tm]) => h('div', { class: 'dn-row' }, h('span', { class: 'dn-av' }), h('span', {}, h('b', { text: n }), h('small', { text: tm }), h('div', { text: t })))));
    dens.addEventListener('change', () => { dnP.dataset.d = dens.value; });
    const fsLabel = h('span', { class: 'fs-px', text: (Number(S.settings.fontsize) || 16) + ' px' });
    const fsT = h('div', { class: 'fs-tx', style: 'font-size:' + (Number(S.settings.fontsize) || 16) + 'px' }, h('b', { text: 'Ada' }), 'The quick brown fox jumps over the lazy dog!');
    const fsP = h('div', { class: 'fs-prev' }, fsLabel, h('div', { class: 'fs-msg' }, h('span', { class: 'fs-av' }), fsT));
    fs.addEventListener('input', () => { fsT.style.fontSize = fs.value + 'px'; fsLabel.textContent = fs.value + ' px'; });
    const designBox = h('input', { type: 'checkbox', checked: S.settings.design !== 'classic', style: 'width:auto', onchange: (e) => { save('design', e.target.checked ? 'clean' : 'classic'); A.applyTheme(); } });
    const btnSel = h('select', { onchange: (e) => { save('btnstyle', e.target.value); A.applyTheme(); } }, h('option', { value: 'soft', text: 'Soft (a tinted fill with an outline)' }), h('option', { value: 'solid', text: 'Solid (a bright fill with a white icon)' }));
    btnSel.value = S.settings.btnstyle === 'solid' ? 'solid' : 'soft';
    const lineBox = h('input', { type: 'checkbox', checked: S.settings.btnline === 'off', style: 'width:auto', onchange: (e) => { save('btnline', e.target.checked ? 'off' : 'on'); A.applyTheme(); } });
    const btnP = h('div', { class: 'bs-prev' }, h('button', { class: 'btn pri', type: 'button', text: 'Primary' }), h('button', { class: 'btn', type: 'button', text: 'Normal' }), h('button', { class: 'bs-round on', type: 'button', title: 'Like', 'aria-label': 'Like' }, ico('star')), h('button', { class: 'bs-round', type: 'button', title: 'Reply', 'aria-label': 'Reply' }, ico('reply')));
    el.append(h('h4', { text: 'Appearance' }), h('label', { class: 'perm', style: 'display:flex;gap:10px;align-items:flex-start;margin:0 0 12px' }, designBox, h('span', {}, h('b', { text: 'Clean design' }), h('div', { class: 'muted', style: 'font-size:12.5px;margin-top:2px', text: 'The calm, flat Phosphor look: tidy surfaces, a turquoise accent, no glows. Turn it off for the older style with built-in themes. Custom themes always use the clean layout.' }))), ...field('Theme', theme), tools, ...field('Animation style', motion), moP, h('div', { class: 'muted', style: 'font-size:12px;margin:-4px 0 8px', text: 'A theme can choose its own animation style. It wins over this setting while it is on!' }), ...field('Message display', dens), dnP, ...field('Button style', btnSel), h('label', { class: 'perm', style: 'display:flex;gap:8px;align-items:center;margin:4px 0 8px' }, lineBox, 'Remove button outlines'), btnP, ...field('Chat font size', fs), fsP, ...field('My status', stBox));
  }
  function pNotify(el) {
    const save = (k, v) => { S.settings[k] = v; api('PUT', '/api/settings', { [k]: v }).catch(() => {}); };
    const snd = h('input', { type: 'checkbox', checked: S.settings.sound !== 'off', style: 'width:auto', onchange: (e) => save('sound', e.target.checked ? 'on' : 'off') });
    const snd2 = h('input', { type: 'checkbox', checked: S.settings.sound_send !== 'off', style: 'width:auto', onchange: (e) => save('sound_send', e.target.checked ? 'on' : 'off') });
    const snd3 = h('input', { type: 'checkbox', checked: S.settings.sound_ui !== 'off', style: 'width:auto', onchange: (e) => save('sound_ui', e.target.checked ? 'on' : 'off') });
    const scope = h('select', { onchange: (e) => save('notify_scope', e.target.value), style: 'max-width:340px' }, h('option', { value: 'all', text: 'Every message in places I am not looking at' }), h('option', { value: 'mentions', text: 'Only mentions and direct messages' }));
    scope.value = S.settings.notify_scope === 'mentions' ? 'mentions' : 'all';
    const supported = 'Notification' in window;
    el.append(h('h4', { text: 'Notifications' }), ...field('Tell me about', scope), h('div', { class: 'muted', style: 'font-size:12px;margin:4px 0 12px', text: 'Messages in the channel you are reading never ping you. Muted channels and servers stay quiet, unless someone mentions you.' }), h('label', { class: 'perm' }, snd, h('span', { text: 'Play a sound when messages arrive somewhere else' })), h('label', { class: 'perm' }, snd2, h('span', { text: 'Play a sound when I send a message' })), h('label', { class: 'perm' }, snd3, h('span', { text: 'Interface sounds (clicks, menus, success and error chimes)' })), h('div', { style: 'margin:6px 0 0 42px' }, h('button', { class: 'btn sm', type: 'button', text: '▶ Play the sound', onclick: () => A.beep() }), h('span', { class: 'muted', style: 'font-size:12px;margin-left:10px', text: 'The “scoot” sound' })), h('div', { style: 'margin-top:12px' }, supported ? h('button', { class: 'btn', text: Notification.permission === 'granted' ? 'Desktop notifications are on ✓' : 'Turn on desktop notifications', disabled: Notification.permission === 'granted', onclick: () => Notification.requestPermission().then(() => userSettings()) }) : h('span', { class: 'muted', text: 'This browser cannot show notifications.' })));
  }
    // credits for the pictures and fonts Phosphor uses
  function pAbout(el) {
      const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
      el.append(h('h4', { text: 'About and credits' }),
        h('div', { class: 'credit' }, h('b', { text: 'Source code' }), h('p', {}, 'Phosphor is free and open. Read the code, report a problem or make your own copy!'),
          h('a', { class: 'btn sm src-btn', href: 'https://github.com/patientduck394/Phosphor', target: '_blank', rel: 'noopener noreferrer' }, ico('code'), h('span', { text: 'Source code' }))),
        h('div', { class: 'credit' }, h('b', { text: 'Twemoji' }), h('p', {}, 'All emojis are drawn with ', link('https://github.com/jdecked/twemoji', 'Twemoji'), ' graphics, Copyright 2019 Twitter, Inc and other contributors, licensed under ', link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), '. The graphics are used as they are, with no changes!')),
        h('div', { class: 'credit' }, h('b', { text: 'Themes' }), h('p', {}, 'Every theme, the built-in ones, the ones people shared in Discover (before and after this notice) and the ones you make, is released under ', link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0 1.0'), ' (public domain). Themes belong to everybody: use, change and share them freely, no credit needed!')),
        h('div', { class: 'credit' }, h('b', { text: 'Vadivam icons' }), h('p', {}, 'Interface icons are from Vadivam by Praveen Juge, MIT license!')));
  }
  // ---------- your email address ----------
  function emailBox() {
    const mail = h('input', { type: 'email', autocomplete: 'email', maxlength: 120, value: S.me.email || '', placeholder: 'you@example.com' });
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Your password' });
    return h('div', { style: 'margin-bottom:22px' }, h('h4', { text: 'Email address' }), h('div', { class: 'muted', style: 'font-size:12.5px;margin-bottom:6px', text: S.me.email ? 'Only you and the Phosphor admins can see it.' : 'Your account has no email address yet. Add one so your account is tied to you!' }), ...field('Email', mail), ...field('Your password (to confirm)', pw),
      h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn pri', type: 'button', text: 'Save email', onclick: guard(async () => { const r = await api('PUT', '/api/me/email', { email: mail.value, password: pw.value }); S.me.email = r.email; pw.value = ''; toast('Email saved!'); }) })));
  }
  // ---------- deleting your account ----------
  function deleteAccountBox() {
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Your password' });
    const who = h('input', { type: 'text', placeholder: 'Type your username: ' + S.me.username });
    const arch = h('button', { class: 'btn', type: 'button', text: 'Archive my account', title: 'Closes your account like a deletion, but the Phosphor team keeps a copy they can restore', onclick: guard(async () => {
      if (who.value.trim().toLowerCase() !== S.me.username.toLowerCase()) return toast('Type your username to confirm!', true);
      if (!confirm('This closes your account: nobody can see it and you cannot sign in. The Phosphor team keeps a copy in an archive and can bring it back. Continue?')) return;
      await api('POST', '/api/me/archive', { password: pw.value, confirm: who.value });
      A.closeSocket(); location.href = '/';
    }) });
    const go = h('button', { class: 'btn dng', type: 'button', text: 'Delete my account for good', onclick: guard(async () => {
      if (who.value.trim().toLowerCase() !== S.me.username.toLowerCase()) return toast('Type your username to confirm!', true);
      if (!confirm('This deletes your account, your profile, friends, notes and settings. Messages you sent stay but show a deleted user. This cannot be undone. Continue?')) return;
      await api('POST', '/api/me/delete', { password: pw.value, confirm: who.value });
      A.closeSocket(); location.href = '/';
    }) });
    return h('div', { class: 'danger-zone', style: 'margin-top:26px;padding:14px;border:1px solid var(--danger);border-radius:14px' }, h('h4', { text: 'Delete my account', style: 'color:var(--danger);margin-top:0' }),
      h('div', { class: 'muted', style: 'font-size:12.5px;margin-bottom:8px', text: 'Delete removes everything for good. Archive hides your account the same way, but keeps a copy the Phosphor team can restore. Servers you own go to the member who has been there the longest, or disappear if nobody else is in them!' }), ...field('Password', pw), ...field('Confirm your username', who), h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap' }, arch, go));
  }
  async function pSecurity(el) {
    const old = h('input', { type: 'password', autocomplete: 'current-password' });
    const nw = h('input', { type: 'password', autocomplete: 'new-password' });
    el.append(emailBox(), h('h4', { text: 'Change password' }), ...field('Old password', old), ...field('New password (8 or more characters)', nw), h('div', { style: 'margin:12px 0 22px' }, h('button', { class: 'btn pri', text: 'Change password', onclick: guard(async () => { await api('POST', '/api/password', { old: old.value, password: nw.value }); old.value = nw.value = ''; toast('Password changed! Other devices were signed out.'); }) })), h('h4', { text: 'Where you are signed in' }));
    const r = await api('GET', '/api/sessions').catch(() => null);
    if (!r) { el.append(deleteAccountBox()); return; }
    for (const s of r.sessions) el.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('div', { text: (s.ua || 'Unknown device').slice(0, 70) }), h('div', { class: 'muted', text: 'Since ' + new Date(s.created).toLocaleString() + (s.current ? ' · this device' : '') })), s.current ? null : h('button', { class: 'btn sm dng', text: 'Sign out', onclick: guard(async () => { await api('DELETE', '/api/sessions/' + s.id); el.textContent = ''; pSecurity(el); }) })));
    el.append(deleteAccountBox());
  }
  async function pAdmin(el) { window.PHM.adminPane(el); }

  // ---------- open a Radii file from a message: collaborate (live sync) or take a private copy ----------
  const KNOWN_APPS = ['writeout', 'bitbook', 'amber', 'taskra', 'hexa', 'inkpath', 'zonerider', 'cabinet', 'imbuer', 'formly', 'omicron'];
  const rid = (p) => p + Math.random().toString(36).slice(2, 11).padEnd(9, 'x');
  function radiiOpen(f) {
    const kind = A.radiiKind(f.name);
    if (!kind) return;
    const base = A.siteBase();
    const local = /^http:\/\/(localhost|127\.0\.0\.1)/.test(base);
    const origin = new URL(base).origin;
    // which app: a .radii file says so itself
    const appFor = async () => {
      if (kind[0] !== 'radii') return kind[0];
      const j = JSON.parse(await (await fetch(A.blobUrl(f.id))).text());
      if (!KNOWN_APPS.includes(j.app)) throw new Error('That .radii file does not say which app it is for!');
      return j.app;
    };
    // the window must open inside the click (or the browser blocks it), so it opens empty first and is pointed at the app a moment later
    const go = (how) => async () => {
      const w = window.open('about:blank', '_blank');
      if (!w) return toast('Your browser blocked the new window. Allow pop-ups for Phosphor!', true);
      m.close();
      try {
        const app = await appFor();
        if (how === 'live') {
          const r = await api('POST', '/api/live', { blob: f.id });
          w.location.href = base + '/' + app + '/?file=' + rid('ps') + '#overshare=' + r.slug + '.' + r.key + '&via=phosphor&n=' + encodeURIComponent((S.me.display || S.me.username || 'Guest').slice(0, 24)) + (local ? '&o=' + encodeURIComponent(location.origin) : '');
        } else {
          const text = await (await fetch(A.blobUrl(f.id))).text();
          w.location.href = base + '/' + app + '/?file=' + rid('pc') + '#phosphor-copy=1' + (local ? '&o=' + encodeURIComponent(location.origin) : '');
          const onMsg = (e) => {
            if (e.source !== w || e.origin !== origin || !e.data || e.data.type !== 'phosphor-ready') return;
            window.removeEventListener('message', onMsg);
            w.postMessage({ type: 'phosphor-file', name: f.name, text }, origin);
          };
          window.addEventListener('message', onMsg);
          setTimeout(() => window.removeEventListener('message', onMsg), 120000);
        }
      } catch (e) {
        w.close();
        toast(e.message || 'Could not open that file!', true);
      }
    };
    const card = (title, text, tag, run) => h('button', { type: 'button', class: 'rf-card', onclick: run }, h('b', { text: title }), h('span', { text }), h('i', { class: 'rf-tag', text: tag }));
    const body = h('div', { class: 'rf-dialog' },
      h('div', { class: 'muted', text: f.name + ' opens in ' + kind[1] + '. How do you want to open it?' }),
      card('Collaborate (live sync)', 'Everyone who opens it this way works on the very same copy. Your changes appear for them, and theirs for you, live!', 'Shared', go('live')),
      card('Get a private copy', 'Opens your own copy as a new document. Nothing you change is shared, and nobody else sees it!', 'Just you', go('copy')));
    const m = modal('Open a Radii file', body, h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => m.close() }));
  }
  window.PHS = { switchAccounts, categoryMenu, markAllRead, railMenu, markServerRead, kdViewer, radiiOpen, cropDialog, eventsDialog, refreshEvents: () => evRedraw && document.querySelector('.evlist') && evRedraw(), pollDialog, threadDialog, quickSwitch, markRead, addServer, serverMenu, channelEditor, channelMenu, serverSettings, profile, addFriend, newDm, userSettings, picker: A.picker, invite, modal, addTheme, memberMenu };
})();
