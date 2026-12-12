// Phosphor API, part 6: Stickies on whiteboard channels, and Discover (servers, themes, custom emojis, stickers and GIFs that people share).
// Stickers and GIFs are sent in chat as a small token the app draws as a picture: [sticker:BLOBID] and [gif:BLOBID].

import { bad, json, clean, cleanName, EMOJI_NAME, rate, standing, need, can, P, saveBlob, readBlob, dropBlob, imageFromDataUrl, isAnimated } from './lib.js';
import { publish, brief, usersById, channelFor, viewers, serverMembers } from './core.js';
import { sys } from './api.js';
import { strokesOf } from './api11.js';

// ---------- Stickies: notes, big text and big emoji people put on a whiteboard channel ----------
const KINDS = ['note', 'text', 'emoji', 'image', 'drawing'];
const isPic = (k) => k === 'image' || k === 'drawing';   // a picture sticky points at an uploaded picture; a drawing is a see-through one made on the board
const COLORS = ['yellow', 'orange', 'pink', 'blue', 'green', 'purple', 'white'];
const MAX_STICKIES = 200;
// a whiteboard is a fixed-size world in pixels (the same on every screen); items sit at pixel positions in it
const WORLD = { small: [2400, 1500], medium: [4000, 2500], large: [6400, 4000] };
const worldOf = (ch) => WORLD[ch.board_size] || WORLD.medium;
const SIZE = { note: [120, 90, 520, 520], text: [140, 60, 900, 500], image: [80, 60, 1400, 1400], drawing: [40, 30, 2400, 1800], emoji: [40, 40, 360, 360] };   // [min w, min h, max w, max h]
const clampSize = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
const stickyOut = (r, users) => ({ id: r.id, channel_id: r.channel_id, kind: r.kind, text: r.text, color: r.color, x: r.x, y: r.y, rot: r.rot, pinned: !!r.pinned, w: r.w || null, h: r.h || null, author: brief(users.get(r.author_id)) || { id: r.author_id, display: 'Someone' }, updated: r.updated });
const clampPos = (v, d, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : d; };
async function loadSticky(D, id) {
  const r = await D.first('SELECT * FROM stickies WHERE id=?', id);
  if (!r) bad('That sticky is gone!', 404);
  return r;
}
async function listStickies(x, m) {
  const { D, me } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'whiteboard') bad('Only whiteboard channels have stickies!');
  const rows = await D.all('SELECT * FROM stickies WHERE channel_id=? ORDER BY id', ch.id);
  const users = await usersById(D, rows.map((r) => r.author_id));
  return json({ stickies: rows.map((r) => stickyOut(r, users)), strokes: await strokesOf(D, ch.id) });
}
async function createSticky(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'whiteboard') bad('Only whiteboard channels have stickies!');
  if (!can(st, P.SEND)) bad('You cannot add stickies here!', 403);
  await rate(D, 'stk:' + me.id, 40, 300);
  const b = await x.body();
  const kind = KINDS.includes(b.kind) ? b.kind : 'note';
  let text = clean(b.text, kind === 'emoji' ? 40 : 400);
  if (kind === 'emoji' && !text.trim()) bad('Pick an emoji!');
  if (isPic(kind)) {
    // a picture sticky points at a picture you uploaded (b:<number>)
    const mm = /^b:(\d+)$/.exec(String(b.text || ''));
    if (!mm) bad('Pick a picture first!');
    const bl = await D.first('SELECT id, mime, owner FROM blobs WHERE id=? AND ready=1', Number(mm[1]));
    if (!bl || bl.owner !== me.id || !/^image\//.test(bl.mime)) bad('That is not one of your pictures!');
    text = 'b:' + bl.id;
  }
  if ((await D.first('SELECT COUNT(*) AS n FROM stickies WHERE channel_id=?', ch.id)).n >= MAX_STICKIES) bad('This board is full! Remove a sticky first (up to ' + MAX_STICKIES + ').');
  const color = COLORS.includes(b.color) ? b.color : 'yellow';
  const now = Date.now();
  const rot = Math.round(Math.random() * 6 - 3);
  const [WW, WH] = worldOf(ch);
  const sz = SIZE[kind];
  const cw = b.w !== undefined ? clampSize(b.w, sz[0], sz[2]) : null, chh = b.h !== undefined ? clampSize(b.h, sz[1], sz[3]) : null;
  const row = await D.first('INSERT INTO stickies(channel_id,kind,text,color,x,y,rot,author_id,created,updated,w,h) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *', ch.id, kind, text, color, clampPos(b.x, Math.round(WW / 2 - 100), WW - 40), clampPos(b.y, Math.round(WH / 2 - 80), WH - 40), rot, me.id, now, now, cw, chh);
  const out = stickyOut(row, new Map([[me.id, me]]));
  await publish(env, await viewers(D, ch), 'sticky_set', { sticky: out });
  return json({ sticky: out });
}
async function patchSticky(x, m) {
  const { D, me, env } = x;
  const row = await loadSticky(D, Number(m[1]));
  const { ch, st } = await channelFor(D, me.id, row.channel_id);
  if (!can(st, P.SEND)) bad('You cannot change stickies here!', 403);
  const b = await x.body();
  const sets = [];
  const vals = [];
  // pinning: the person who added the item (or a moderator) can pin and unpin it; while it is pinned nobody can change or remove it
  if (b.pinned !== undefined) {
    if (!(row.author_id === me.id || can(st, P.MANAGE_MESSAGES))) bad('Only the person who added it, or a moderator, can pin it!', 403);
    sets.push('pinned=?'); vals.push(b.pinned ? 1 : 0);
  }
  if (row.pinned && Object.keys(b).some((k) => k !== 'pinned')) bad('This item is pinned: unpin it first!', 403);
  const [WW, WH] = worldOf(ch);
  if (b.text !== undefined && isPic(row.kind)) {
    // b:<same picture>;w=<width>;c=<left>,<top>,<right>,<bottom> (a crop, as fractions of the picture)
    const m = /^b:(\d+)(?:;w=(\d{2,4}))?(?:;c=([\d.]+),([\d.]+),([\d.]+),([\d.]+))?$/.exec(String(b.text));
    const cur = /^b:(\d+)/.exec(row.text);
    if (!m || !cur) bad('That change to the picture is not valid!');
    if (Number(m[1]) !== Number(cur[1])) {
      // the picture was replaced (cropped in the editor): it has to be one of your own uploaded pictures
      const bl = await D.first('SELECT id, mime, owner FROM blobs WHERE id=? AND ready=1', Number(m[1]));
      if (!bl || bl.owner !== me.id || !/^image\//.test(bl.mime)) bad('That is not one of your pictures!');
      row._oldBlob = Number(cur[1]);
    }
    if (m[2] && (Number(m[2]) < 60 || Number(m[2]) > 1200)) bad('Pictures can be 60 to 1200 pixels wide!');
    if (m[3] !== undefined) {
      const [l, t, r, bt] = [m[3], m[4], m[5], m[6]].map(Number);
      if (![l, t, r, bt].every((v) => v >= 0 && v <= 1) || r - l < 0.04 || bt - t < 0.04) bad('That crop is not valid!');
    }
    sets.push('text=?'); vals.push(String(b.text));
  }
  if (b.text !== undefined && !isPic(row.kind)) { sets.push('text=?'); vals.push(clean(b.text, row.kind === 'emoji' ? 40 : 400)); }
  if (b.color !== undefined && COLORS.includes(b.color)) { sets.push('color=?'); vals.push(b.color); }
  if (b.x !== undefined) { sets.push('x=?'); vals.push(clampPos(b.x, row.x, WW - 40)); }
  if (b.y !== undefined) { sets.push('y=?'); vals.push(clampPos(b.y, row.y, WH - 40)); }
  const sz = SIZE[row.kind] || SIZE.note;
  if (b.w !== undefined) { const v = b.w === null ? null : clampSize(b.w, sz[0], sz[2]); if (v !== undefined) { sets.push('w=?'); vals.push(v); } }
  if (b.h !== undefined) { const v = b.h === null ? null : clampSize(b.h, sz[1], sz[3]); if (v !== undefined) { sets.push('h=?'); vals.push(v); } }
  if (b.rot !== undefined) { sets.push('rot=?'); vals.push(Math.max(-12, Math.min(12, Math.round(Number(b.rot) || 0)))); }
  if (!sets.length) return json({ ok: true });
  sets.push('updated=?'); vals.push(Date.now());
  await D.run(`UPDATE stickies SET ${sets.join(',')} WHERE id=?`, ...vals, row.id);
  if (row._oldBlob) await dropBlob(D, row._oldBlob);
  const now = await loadSticky(D, row.id);
  const out = stickyOut(now, await usersById(D, [now.author_id]));
  await publish(env, await viewers(D, ch), 'sticky_set', { sticky: out });
  return json({ sticky: out });
}
async function deleteSticky(x, m) {
  const { D, me, env } = x;
  const row = await loadSticky(D, Number(m[1]));
  const { ch, st } = await channelFor(D, me.id, row.channel_id);
  if (row.author_id !== me.id && !can(st, P.MANAGE_MESSAGES)) bad('You can only remove your own stickies!', 403);
  if (row.pinned) bad('This item is pinned: unpin it first!', 403);
  await D.run('DELETE FROM stickies WHERE id=?', row.id);
  const pic = isPic(row.kind) && /^b:(\d+)$/.exec(row.text);
  if (pic) await dropBlob(D, Number(pic[1]));
  await publish(env, await viewers(D, ch), 'sticky_del', { id: row.id, channel_id: ch.id });
  return json({ ok: true });
}

// ---------- Discover ----------
export const LICENSES = ['CC0', 'CC BY', 'CC BY-SA', 'CC BY-NC', 'Original: free to use with credit', 'Original: free to use'];
const KINDS_D = ['theme', 'emoji', 'sticker', 'gif'];
const likeOf = (q) => '%' + String(q || '').replace(/[%_\\]/g, ' ').trim().toLowerCase() + '%';

async function discoverServers(x) {
  const { D, me, url } = x;
  const q = likeOf(url.searchParams.get('q'));
  const rows = await D.all('SELECT s.id, s.name, s.icon, s.banner, s.description, s.color, s.tags, (SELECT COUNT(*) FROM members m WHERE m.server_id=s.id) AS members, (SELECT 1 FROM members m2 WHERE m2.server_id=s.id AND m2.user_id=?) AS mine FROM servers s WHERE s.discoverable=1 AND s.admin_hidden=0 AND (lower(s.name) LIKE ? OR lower(s.description) LIKE ? OR lower(s.tags) LIKE ?) ORDER BY members DESC, s.id DESC LIMIT 60', me.id, q, q, q);
  return json({ servers: rows.map((r) => ({ ...r, mine: !!r.mine })) });
}
async function joinDiscoverServer(x, m) {
  const { D, me, env } = x;
  await rate(D, 'join:' + me.id, 20, 3600);
  const sid = Number(m[1]);
  const s = await D.first('SELECT id FROM servers WHERE id=? AND discoverable=1 AND admin_hidden=0', sid);
  if (!s) bad('That server is not in Discover anymore!', 404);
  if (await D.first('SELECT 1 AS x FROM bans WHERE server_id=? AND user_id=?', sid, me.id)) bad('You are banned from that server!', 403);
  if (await D.first('SELECT 1 AS x FROM members WHERE server_id=? AND user_id=?', sid, me.id)) return json({ server_id: sid, already: true });
  if ((await D.first('SELECT COUNT(*) AS n FROM members WHERE user_id=?', me.id)).n >= 100) bad('You can be in up to 100 servers!');
  await D.run('INSERT INTO members(server_id,user_id,joined) VALUES(?,?,?)', sid, me.id, Date.now());
  await sys(x, sid, `Welcome, ${me.display || me.username}! They found the server in Discover.`);
  await publish(env, await serverMembers(D, sid), 'member_add', { server_id: sid, user: { ...brief(me), nick: '', role_ids: [], status: 'online' } });
  return json({ server_id: sid });
}
const itemOut = (r, users, mine) => ({ id: r.id, kind: r.kind, name: r.name, tags: r.tags, blob_id: r.blob_id || null, data: r.kind === 'theme' ? r.data : undefined, license: r.kind === 'theme' ? 'CC0' : r.license, credit: r.kind === 'theme' ? '' : r.credit, public: !!r.public, uses: r.uses, created: r.created, owner: brief(users.get(r.owner_id)), mine: r.owner_id === mine.me, saved: mine.saved.has(r.id) });
async function itemsOut(D, rows, me) {
  const users = await usersById(D, rows.map((r) => r.owner_id));
  const lib = rows.length ? await D.all(`SELECT item_id FROM library WHERE user_id=? AND item_id IN (${rows.map(() => '?').join(',')})`, me.id, ...rows.map((r) => r.id)) : [];
  const ctx = { me: me.id, saved: new Set(lib.map((r) => r.item_id)) };
  // how many people are wearing a theme right now (the app tells us which Discover theme is switched on in the setting theme_src)
  const themeIds = rows.filter((r) => r.kind === 'theme').map((r) => String(r.id));
  const using = new Map();
  if (themeIds.length) for (const r of await D.all(`SELECT v, COUNT(*) AS n FROM settings WHERE k='theme_src' AND v IN (${themeIds.map(() => '?').join(',')}) GROUP BY v`, ...themeIds)) using.set(r.v, r.n);
  return rows.map((r) => { const o = itemOut(r, users, ctx); if (r.kind === 'theme') o.using = using.get(String(r.id)) || 0; return o; });
}
async function listDiscover(x) {
  const { D, me, url } = x;
  const kind = url.searchParams.get('kind');
  if (!KINDS_D.includes(kind)) bad('Pick themes, emojis, stickers or gifs!');
  const q = likeOf(url.searchParams.get('q'));
  const sort = url.searchParams.get('sort') === 'new' ? 'created DESC' : 'uses DESC, created DESC';
  const rows = await D.all(`SELECT * FROM discover WHERE kind=? AND public=1 AND (lower(name) LIKE ? OR lower(tags) LIKE ?) ORDER BY ${sort} LIMIT 80`, kind, q, q);
  return json({ items: await itemsOut(D, rows, me) });
}
async function myLibrary(x) {
  const { D, me, url } = x;
  const kind = url.searchParams.get('kind');
  if (!KINDS_D.includes(kind)) bad('Pick themes, emojis, stickers or gifs!');
  const rows = await D.all('SELECT d.* FROM discover d WHERE d.kind=? AND (d.owner_id=? OR d.id IN (SELECT item_id FROM library WHERE user_id=?)) ORDER BY d.created DESC LIMIT 200', kind, me.id, me.id);
  return json({ items: await itemsOut(D, rows, me) });
}
const cleanTags = (t) => clean(String(t || '').toLowerCase().replace(/[^a-z0-9, -]/g, ''), 60);
const hexColor = /^#[0-9a-fA-F]{6}$/;
async function publishItem(x) {
  const { D, me } = x;
  await rate(D, 'disc:' + me.id, 30, 3600);
  const b = await x.body(4 * 1024 * 1024);
  const kind = b.kind;
  if (!KINDS_D.includes(kind)) bad('Pick themes, emojis, stickers or gifs!');
  const name = cleanName(b.name, 40);
  if (name.length < 2) bad('Give it a name (at least 2 letters)!');
  const license = kind === 'theme' ? 'CC0' : LICENSES.includes(b.license) ? b.license : '';   // every theme is CC0 (public domain): a look belongs to everybody
  if (kind === 'emoji' && !license) bad('Pick a license for the emoji! It tells people how they may use it.');
  const isPublic = b.public === false ? 0 : 1;
  const credit = kind === 'theme' ? '' : clean(b.credit, 80);
  let blob = null;
  let data = '';
  if (kind === 'theme') {
    let t = b.data;
    try { t = typeof t === 'string' ? JSON.parse(t) : t; } catch (e) { bad('That theme is not valid!'); }
    if (!t || !Array.isArray(t.c) || t.c.length !== 5 || !t.c.every((c) => hexColor.test(String(c)))) bad('That theme is not valid!');
    data = JSON.stringify({ n: name, c: t.c.map((c) => c.toLowerCase()), m: ['bouncy', 'smooth', 'snappy', 'dreamy', 'none'].includes(t.m) ? t.m : 'bouncy', k: t.k ? 1 : 0, g: t.g ? 1 : 0, tr: Array.isArray(t.tr) ? [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.min(80, Math.round(Number(t.tr[i]) || 0)))) : [0, 0, 0, 0, 0] });
  } else {
    const max = kind === 'emoji' ? 256 * 1024 : kind === 'sticker' ? 512 * 1024 : 3 * 1024 * 1024;
    const { bytes, mime } = imageFromDataUrl(b.image, max);
    if (kind === 'gif' && !/image\/(gif|webp|png|jpeg)/.test(mime)) bad('GIFs need to be a GIF, WebP, PNG or JPEG picture!');
    if (kind === 'emoji' && !EMOJI_NAME.test(String(b.name || '').trim())) bad('Emoji names are 2 to 32 letters, numbers and underscores!');
    blob = await saveBlob(D, { kind: 'discover', mime, name, owner: me.id, bytes });
  }
  const row = await D.first('INSERT INTO discover(kind,owner_id,name,tags,blob_id,data,license,credit,public,created) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING *', kind, me.id, name, cleanTags(b.tags), blob, data, license, credit, isPublic, Date.now());
  return json({ item: (await itemsOut(D, [row], me))[0] });
}
async function deleteItem(x, m) {
  const { D, me } = x;
  const row = await D.first('SELECT * FROM discover WHERE id=?', Number(m[1]));
  if (!row) bad('No such item!', 404);
  if (row.owner_id !== me.id) bad('Only the person who shared it can remove it!', 403);
  await D.batch([D.stmt('DELETE FROM library WHERE item_id=?', row.id), D.stmt('DELETE FROM discover WHERE id=?', row.id)]);
  return json({ ok: true });
}
async function saveItem(x, m) {
  const { D, me } = x;
  const row = await D.first('SELECT * FROM discover WHERE id=? AND (public=1 OR owner_id=?)', Number(m[1]), me.id);
  if (!row) bad('No such item!', 404);
  if ((await D.first('SELECT COUNT(*) AS n FROM library WHERE user_id=?', me.id)).n >= 400) bad('Your library is full (400 items)!');
  const r = await D.run('INSERT OR IGNORE INTO library(user_id,item_id,created) VALUES(?,?,?)', me.id, row.id, Date.now());
  if (r && r.meta && r.meta.changes === 0) return json({ ok: true });
  await D.run('UPDATE discover SET uses=uses+1 WHERE id=?', row.id);
  return json({ ok: true });
}
async function unsaveItem(x, m) {
  await x.D.run('DELETE FROM library WHERE user_id=? AND item_id=?', x.me.id, Number(m[1]));
  return json({ ok: true });
}
// a shared emoji goes into one of YOUR servers (you need the Manage emojis power there): the picture is copied, so it stays if the original is removed
async function useEmoji(x, m) {
  const { D, me, env } = x;
  const row = await D.first("SELECT * FROM discover WHERE id=? AND kind='emoji' AND (public=1 OR owner_id=?)", Number(m[1]), me.id);
  if (!row) bad('No such emoji!', 404);
  const b = await x.body();
  const sid = Number(b.server_id);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_EMOJIS, 'You cannot add emojis to that server!');
  const name = String(b.name || row.name).trim().replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
  if (!EMOJI_NAME.test(name)) bad('Emoji names are 2 to 32 letters, numbers and underscores!');
  if (await D.first('SELECT 1 AS x FROM emojis WHERE server_id=? AND name=?', sid, name)) bad('That server already has an emoji with that name!', 409);
  if ((await D.first('SELECT COUNT(*) AS n FROM emojis WHERE server_id=?', sid)).n >= 100) bad('A server can have up to 100 custom emojis!');
  const blob = await readBlob(D, row.blob_id);
  if (!blob) bad('That emoji picture is gone!', 404);
  const bid = await saveBlob(D, { kind: 'emoji', mime: blob.mime, name, owner: me.id, bytes: blob.bytes });
  const e = await D.first('INSERT INTO emojis(server_id,name,blob_id,animated,creator_id,created) VALUES(?,?,?,?,?,?) RETURNING id, server_id, name, blob_id, animated', sid, name, bid, isAnimated(blob.bytes, blob.mime), me.id, Date.now());
  await D.run('UPDATE discover SET uses=uses+1 WHERE id=?', row.id);
  await publish(env, await serverMembers(D, sid), 'emoji_add', { emoji: e });
  return json({ emoji: e, license: row.license });
}

export const routes6 = [
  ['GET', /^\/api\/channels\/(\d+)\/stickies$/, listStickies],
  ['POST', /^\/api\/channels\/(\d+)\/stickies$/, createSticky],
  ['PATCH', /^\/api\/stickies\/(\d+)$/, patchSticky],
  ['DELETE', /^\/api\/stickies\/(\d+)$/, deleteSticky],
  ['GET', /^\/api\/discover\/servers$/, discoverServers],
  ['POST', /^\/api\/discover\/servers\/(\d+)\/join$/, joinDiscoverServer],
  ['GET', /^\/api\/discover$/, listDiscover],
  ['POST', /^\/api\/discover$/, publishItem],
  ['DELETE', /^\/api\/discover\/(\d+)$/, deleteItem],
  ['POST', /^\/api\/discover\/(\d+)\/use$/, useEmoji],
  ['GET', /^\/api\/library$/, myLibrary],
  ['PUT', /^\/api\/library\/(\d+)$/, saveItem],
  ['DELETE', /^\/api\/library\/(\d+)$/, unsaveItem],
];
