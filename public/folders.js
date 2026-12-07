// Phosphor server folders: group servers under one icon in the server bar. Click a folder to open or close it, drag a server onto another server (or a folder) to group them,
// right click a server or a folder for the rest. They are saved in your settings, so they follow you to your other devices.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, ico, api, blobUrl } = A;
  const { S } = window.PH;
  const COLORS = ['#ff9b3d', '#22d3ee', '#a97bff', '#ff6fae', '#4ade80', '#f5c542', '#4d8dff', '#94a3b8'];
  let F = null, dragId = null;
  const uid = () => Math.random().toString(36).slice(2, 8);
  function load() {
    if (F) return F;
    try { F = JSON.parse((S.settings && S.settings.folders) || '[]'); } catch (e) { F = []; }
    if (!Array.isArray(F)) F = [];
    F = F.filter((f) => f && f.id && Array.isArray(f.ids)).map((f) => ({ id: String(f.id), name: String(f.name || 'Folder').slice(0, 24), color: /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : COLORS[0], open: !!f.open, ids: f.ids.map(Number).filter(Boolean) }));
    return F;
  }
  function save() {
    const have = new Set((S.servers || []).map((s) => s.id));
    load(); F.forEach((f) => { f.ids = f.ids.filter((id) => have.has(id)); }); F = F.filter((f) => f.ids.length);   // servers you left, and folders that ended up empty, disappear (the same objects stay, so buttons already on the page keep working)
    const v = JSON.stringify(F.map((f) => ({ id: f.id, name: f.name, color: f.color, open: f.open, ids: f.ids })));
    if (v.length > 1900) { A.toast('That is a lot of folders! Remove one first.', true); return; }
    S.settings.folders = v; api('PUT', '/api/settings', { folders: v }).catch(() => {});
    A.renderRail();
  }
  const folderOf = (sid) => load().find((f) => f.ids.includes(sid));

  // the server bar order: servers in the order you have them, with each folder standing where its first server was
  function items(servers) {
    load(); const by = new Map(servers.map((s) => [s.id, s])), seen = new Set(), out = [];
    for (const s of servers) {
      const f = F.find((x) => x.ids.includes(s.id));
      if (!f) out.push({ t: 's', s });
      else if (!seen.has(f.id)) { seen.add(f.id); out.push({ t: 'f', f, servers: f.ids.map((id) => by.get(id)).filter(Boolean) }); }
    }
    return out;
  }

  // ---------- changing folders ----------
  function create(sids, name, color) { load(); sids.forEach((id) => { const o = folderOf(id); if (o) o.ids = o.ids.filter((x) => x !== id); }); F.push({ id: uid(), name: name || 'Folder', color: color || COLORS[F.length % COLORS.length], open: true, ids: sids.slice() }); save(); }
  function add(fid, sid) { load(); const o = folderOf(sid); if (o) o.ids = o.ids.filter((x) => x !== sid); const f = F.find((x) => x.id === fid); if (f && !f.ids.includes(sid)) f.ids.push(sid); save(); }
  function drop(kind, id) {
    if (dragId == null) return; const sid = dragId; dragId = null;
    if (kind === 'f') add(id, sid);
    else if (id !== sid) { const f = folderOf(id); if (f) add(f.id, sid); else create([id, sid]); }
  }
  function dialog(title, f, then) {
    const name = h('input', { type: 'text', maxlength: 24, placeholder: 'Folder name', value: f ? f.name : '', 'aria-label': 'Folder name' });
    let color = f ? f.color : COLORS[load().length % COLORS.length];
    const sw = h('div', { class: 'fl-sw' }, ...COLORS.map((c) => h('button', { type: 'button', class: 'fl-c' + (c === color ? ' on' : ''), style: 'background:' + c, 'aria-label': 'Color ' + c, onclick: (e) => { color = c; sw.querySelectorAll('.fl-c').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } })));
    const bg = h('div', { class: 'modal-bg', onmousedown: (e) => e.target === bg && close() });
    const close = () => { bg.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const go = () => { const n = name.value.trim() || 'Folder'; close(); then(n, color); };
    document.addEventListener('keydown', esc);
    bg.append(h('div', { class: 'modal fv-modal', role: 'dialog', 'aria-label': title }, h('div', { class: 'mh' }, h('h3', { text: title }), A.ib('x', 'Close', close)), h('div', { class: 'mb2' }, name, sw), h('div', { class: 'mf' }, h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: close }), h('button', { class: 'btn pri', type: 'button', text: 'Save', onclick: go }))));
    document.body.append(bg); name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); setTimeout(() => { name.focus(); name.select(); }, 30);
  }

  // ---------- menus ----------
  function menuFor(s) {
    load(); const own = folderOf(s.id), out = ['-'];
    if (own) out.push({ label: 'Remove from “' + own.name + '”', run: () => { own.ids = own.ids.filter((x) => x !== s.id); save(); } });
    out.push({ label: 'New folder with this server…', run: () => dialog('New folder', null, (n, c) => create([s.id], n, c)) });
    F.filter((f) => f !== own).slice(0, 8).forEach((f) => out.push({ label: 'Move to “' + f.name + '”', run: () => add(f.id, s.id) }));
    return out;
  }
  function folderMenu(f, e, markRead) {
    e.preventDefault();
    A.menu([
      { label: f.open ? 'Close folder' : 'Open folder', run: () => { f.open = !f.open; save(); } },
      { label: 'Rename or recolor…', run: () => dialog('Edit folder', f, (n, c) => { f.name = n; f.color = c; save(); }) },
      markRead ? { label: 'Mark the servers in it as read', run: markRead } : null,
      '-',
      { label: 'Remove folder (the servers stay)', red: true, run: () => { F = load().filter((x) => x !== f); save(); } },
    ].filter(Boolean), null, { x: e.clientX, y: e.clientY });
  }

  // ---------- drawing ----------
  function wire(btn, kind, id) {
    btn.draggable = true;
    btn.addEventListener('dragstart', (e) => { if (kind !== 's') { e.preventDefault(); return; } dragId = id; e.dataTransfer.setData('text/plain', 'server'); btn.classList.add('fl-drag'); });
    btn.addEventListener('dragend', () => { dragId = null; btn.classList.remove('fl-drag'); document.querySelectorAll('.fl-over').forEach((x) => x.classList.remove('fl-over')); });
    btn.addEventListener('dragover', (e) => { if (dragId == null || (kind === 's' && id === dragId)) return; e.preventDefault(); btn.classList.add('fl-over'); });
    btn.addEventListener('dragleave', () => btn.classList.remove('fl-over'));
    btn.addEventListener('drop', (e) => { e.preventDefault(); btn.classList.remove('fl-over'); drop(kind, id); });
  }
  // the folder: a tile with up to four of its servers, which opens into a column of them
  function folder(it, serverBtn, stat) {
    const f = it.f, wrap = h('div', { class: 'fl' + (f.open ? ' open' : ''), style: '--fc:' + f.color });
    let men = 0, wt = 0, un = false;
    for (const s of it.servers) { const st = stat(s); men += st.men; wt += st.wt; un = un || st.un; }
    const grid = h('div', { class: 'fl-grid' }, ...it.servers.slice(0, 4).map((s) => (s.icon ? h('img', { src: blobUrl(s.icon), alt: '' }) : h('span', { text: s.name.slice(0, 1).toUpperCase() }))));
    const b = h('button', { class: 'si folder', title: f.name + ' (' + it.servers.length + ' server' + (it.servers.length === 1 ? '' : 's') + ')', 'aria-label': 'Folder ' + f.name, 'aria-expanded': f.open ? 'true' : 'false',
      onclick: () => { f.open = !f.open; save(); }, oncontextmenu: (e) => folderMenu(f, e, () => it.servers.forEach((s) => window.PHS && window.PHS.markServerRead && window.PHS.markServerRead(s))) }, f.open ? A.ico('r_folderOpen') : grid);
    if (!f.open && un && !men) b.append(h('i', { class: 'pill' }));
    if (!f.open && wt) b.append(h('span', { class: 'nb nbr', text: wt > 99 ? '99+' : wt }));
    if (!f.open && men) b.append(h('span', { class: 'badge', text: men > 99 ? '99+' : men }));
    wire(b, 'f', f.id); wrap.append(b);
    if (f.open) wrap.append(h('div', { class: 'fl-kids' }, ...it.servers.map((s) => serverBtn(s))));
    return wrap;
  }
  window.PHV = window.PHV || {};
  window.PHV.r_folderOpen = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-1.6 7.2a2 2 0 0 1-2 1.8H6.6a2 2 0 0 1-2-1.8z"/>';
  window.PHFL = { items, folder, wire, menuFor, create, load };
  setTimeout(() => { try { if (S.me && document.getElementById('rail')) A.renderRail(); } catch (e) { /* the app draws it later */ } }, 0);   // the server bar may have been drawn before this file loaded
})();
