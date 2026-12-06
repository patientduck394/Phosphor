// Phosphor API, part 13: Favorites. Your own list, in categories you make yourself. It can hold people, channels, threads and single messages.
// It replaces the old "Saved messages" star: those messages were moved into a category called Messages when this version arrived.

import { bad, json, cleanName, standing, channelVisible } from './lib.js';
import { usersById, brief, hydrate, publish, audienceOf } from './core.js';
import { saveBlob, dropBlob, imageFromDataUrl } from './lib.js';

const MAX_CATS = 12, MAX_ITEMS = 150, KINDS = ['user', 'channel', 'thread', 'message'];

// can this person see that channel right now? (nothing is thrown: a favorite whose place is gone just shows as unavailable)
async function seeChannel(D, me, id) {
  const ch = await D.first('SELECT * FROM channels WHERE id=?', id);
  if (!ch) return null;
  if (ch.server_id == null) return (await D.first('SELECT 1 AS x FROM dm_members WHERE channel_id=? AND user_id=?', id, me.id)) ? { ch, srv: null } : null;
  const st = await standing(D, ch.server_id, me.id);
  if (!st || !channelVisible(ch, st)) return null;
  if (ch.parent_id) { const par = await D.first('SELECT * FROM channels WHERE id=?', ch.parent_id); if (par && !channelVisible(par, st)) return null; }
  const srv = await D.first('SELECT id, name, icon FROM servers WHERE id=?', ch.server_id);
  return { ch, srv };
}
async function dmTitle(D, me, ch) {
  if (ch.name) return ch.name;
  const rows = await D.all('SELECT u.display, u.username FROM dm_members d JOIN users u ON u.id=d.user_id WHERE d.channel_id=? AND d.user_id!=?', ch.id, me.id);
  return rows.map((r) => r.display || r.username).join(', ') || 'Just you';
}

// what a favorite looks like on the page (null = gone or no longer allowed)
async function describe(D, me, f, users) {
  if (f.kind === 'user') { const u = users.get(f.target_id); return u ? { user: brief(u) } : null; }
  if (f.kind === 'channel' || f.kind === 'thread') {
    const v = await seeChannel(D, me, f.target_id);
    if (!v) return null;
    const par = v.ch.parent_id ? await D.first('SELECT name FROM channels WHERE id=?', v.ch.parent_id) : null;
    let dmUser = null; if (v.ch.server_id == null && v.ch.type !== 'group') { const u = await D.first('SELECT u.id, u.username, u.display, u.color, u.avatar, u.bot FROM dm_members d JOIN users u ON u.id=d.user_id WHERE d.channel_id=? AND d.user_id!=?', v.ch.id, me.id); if (u) dmUser = brief(u); }
    return { channel: { id: v.ch.id, name: v.ch.server_id == null ? await dmTitle(D, me, v.ch) : v.ch.name, type: v.ch.type, server_id: v.ch.server_id, server_name: v.srv ? v.srv.name : '', server_icon: v.srv ? v.srv.icon || null : null, dm: v.ch.server_id == null, dm_user: dmUser, parent_name: par ? par.name : '' } };
  }
  const msg = await D.first('SELECT * FROM messages WHERE id=?', f.target_id);
  if (!msg) return null;
  const v = await seeChannel(D, me, msg.channel_id);
  if (!v) return null;
  const hy = (await hydrate(D, [msg], me.id))[0];
  return { message: { id: msg.id, channel_id: msg.channel_id, channel_name: v.ch.server_id == null ? await dmTitle(D, me, v.ch) : v.ch.name, server_id: v.ch.server_id, server_name: v.srv ? v.srv.name : '', content: String(msg.content || '').slice(0, 240), author: hy ? hy.author : brief(users.get(msg.author_id)), created: msg.created } };
}

async function list(x) {
  const { D, me } = x;
  const cats = await D.all('SELECT id, name, position FROM fav_cats WHERE user_id=? ORDER BY position, id', me.id);
  const rows = await D.all('SELECT id, cat_id, kind, target_id, position, created FROM favs WHERE user_id=? ORDER BY position, id', me.id);
  const users = await usersById(D, [...rows.filter((r) => r.kind === 'user').map((r) => r.target_id), ...(await D.all('SELECT DISTINCT m.author_id AS a FROM favs f JOIN messages m ON m.id=f.target_id WHERE f.user_id=? AND f.kind=\'message\'', me.id)).map((r) => r.a)]);
  const out = cats.map((c) => ({ id: c.id, name: c.name, position: c.position, items: [] }));
  for (const f of rows) {
    const c = out.find((k) => k.id === f.cat_id);
    if (!c) continue;
    const info = await describe(D, me, f, users);
    c.items.push({ id: f.id, kind: f.kind, target_id: f.target_id, gone: !info, ...(info || {}) });
  }
  return json({ cats: out });
}

async function ownCat(D, me, id) {
  const c = await D.first('SELECT * FROM fav_cats WHERE id=? AND user_id=?', id, me.id);
  if (!c) bad('That category is not yours!', 404);
  return c;
}
async function addCat(x) {
  const { D, me } = x;
  const b = await x.body();
  const name = cleanName(b.name, 32);
  if (!name) bad('Give the category a name!');
  const n = (await D.first('SELECT COUNT(*) AS n FROM fav_cats WHERE user_id=?', me.id)).n;
  if (n >= MAX_CATS) bad('You can have up to ' + MAX_CATS + ' categories!');
  const pos = (await D.first('SELECT COALESCE(MAX(position),-1)+1 AS p FROM fav_cats WHERE user_id=?', me.id)).p;
  const r = await D.run('INSERT INTO fav_cats(user_id,name,position,created) VALUES(?,?,?,?)', me.id, name, pos, Date.now());
  return json({ id: r.meta.last_row_id, name, position: pos, items: [] });
}
async function patchCat(x, m) {
  const { D, me } = x;
  const c = await ownCat(D, me, Number(m[1]));
  const b = await x.body();
  const name = b.name == null ? c.name : cleanName(b.name, 32);
  if (!name) bad('Give the category a name!');
  await D.run('UPDATE fav_cats SET name=?, position=? WHERE id=?', name, Number.isFinite(Number(b.position)) ? Math.max(0, Math.min(99, Number(b.position))) : c.position, c.id);
  return json({ ok: true });
}
async function delCat(x, m) {
  const { D, me } = x;
  const c = await ownCat(D, me, Number(m[1]));
  await D.run('DELETE FROM favs WHERE cat_id=?', c.id);
  await D.run('DELETE FROM fav_cats WHERE id=?', c.id);
  return json({ ok: true });
}
async function addItem(x) {
  const { D, me } = x;
  const b = await x.body();
  const cat = await ownCat(D, me, Number(b.cat_id));
  let kind = String(b.kind || '');
  const target = Number(b.target_id);
  if (!KINDS.includes(kind) || !Number.isInteger(target) || target < 1) bad('That cannot go in Favorites!');
  if (kind === 'user') { if (!(await D.first('SELECT 1 AS x FROM users WHERE id=?', target))) bad('Nobody has that id!', 404); }
  else if (kind === 'message') {
    const msg = await D.first('SELECT channel_id FROM messages WHERE id=?', target);
    if (!msg || !(await seeChannel(D, me, msg.channel_id))) bad('You cannot see that message!', 403);
  } else {
    const v = await seeChannel(D, me, target);
    if (!v) bad('You cannot see that channel!', 403);
    kind = v.ch.type === 'thread' ? 'thread' : 'channel';   // a thread is always filed as a thread
  }
  if (await D.first('SELECT 1 AS x FROM favs WHERE cat_id=? AND kind=? AND target_id=?', cat.id, kind, target)) return json({ ok: true, already: true });
  const n = (await D.first('SELECT COUNT(*) AS n FROM favs WHERE user_id=?', me.id)).n;
  if (n >= MAX_ITEMS) bad('Favorites can hold up to ' + MAX_ITEMS + ' things!');
  const pos = (await D.first('SELECT COALESCE(MAX(position),-1)+1 AS p FROM favs WHERE cat_id=?', cat.id)).p;
  const r = await D.run('INSERT INTO favs(user_id,cat_id,kind,target_id,position,created) VALUES(?,?,?,?,?,?)', me.id, cat.id, kind, target, pos, Date.now());
  return json({ ok: true, id: r.meta.last_row_id, kind });
}
async function delItem(x, m) {
  await x.D.run('DELETE FROM favs WHERE id=? AND user_id=?', Number(m[1]), x.me.id);
  return json({ ok: true });
}
async function moveItem(x, m) {
  const { D, me } = x;
  const f = await D.first('SELECT * FROM favs WHERE id=? AND user_id=?', Number(m[1]), me.id);
  if (!f) bad('That is not in your Favorites!', 404);
  const b = await x.body();
  const cat = await ownCat(D, me, Number(b.cat_id));
  if (await D.first('SELECT 1 AS x FROM favs WHERE cat_id=? AND kind=? AND target_id=? AND id!=?', cat.id, f.kind, f.target_id, f.id)) { await D.run('DELETE FROM favs WHERE id=?', f.id); return json({ ok: true }); }
  await D.run('UPDATE favs SET cat_id=?, position=? WHERE id=?', cat.id, (await D.first('SELECT COALESCE(MAX(position),-1)+1 AS p FROM favs WHERE cat_id=?', cat.id)).p, f.id);
  return json({ ok: true });
}

export const routes13 = [
  ['GET', /^\/api\/favorites$/, list],
  ['POST', /^\/api\/favorites\/cats$/, addCat],
  ['PATCH', /^\/api\/favorites\/cats\/(\d+)$/, patchCat],
  ['DELETE', /^\/api\/favorites\/cats\/(\d+)$/, delCat],
  ['POST', /^\/api\/favorites\/items$/, addItem],
  ['PATCH', /^\/api\/favorites\/items\/(\d+)$/, moveItem],
  ['DELETE', /^\/api\/favorites\/items\/(\d+)$/, delItem],
];

// ---------- saved profile pictures: keep the ones you like and switch back any time ----------
const MAX_PICS = 24;
async function picList(x) {
  const { D, me } = x;
  const rows = await D.all('SELECT id, blob_id, created FROM avatar_pics WHERE user_id=? ORDER BY id DESC', me.id);
  const cur = (await D.first('SELECT avatar FROM users WHERE id=?', me.id)).avatar || null;
  return json({ pics: rows.map((r) => ({ id: r.id, blob: r.blob_id, created: r.created, current: r.blob_id === cur })), current: cur, max: MAX_PICS });
}
async function picAdd(x) {
  const { D, me } = x;
  const b = await x.body();
  const n = (await D.first('SELECT COUNT(*) AS n FROM avatar_pics WHERE user_id=?', me.id)).n;
  if (n >= MAX_PICS) bad('You can keep up to ' + MAX_PICS + ' pictures! Delete one first.');
  let blob;
  if (b.current) {
    blob = (await D.first('SELECT avatar FROM users WHERE id=?', me.id)).avatar;
    if (!blob) bad('You do not have a profile picture right now!');
    if (await D.first('SELECT 1 AS x FROM avatar_pics WHERE user_id=? AND blob_id=?', me.id, blob)) bad('That picture is already saved!');
  } else {
    const { bytes, mime } = imageFromDataUrl(b.data, 256 * 1024);
    blob = await saveBlob(D, { kind: 'avatar', mime, owner: me.id, bytes });
  }
  await D.run('INSERT INTO avatar_pics(user_id,blob_id,created) VALUES(?,?,?)', me.id, blob, Date.now());
  return picList(x);
}
async function picUse(x, m) {
  const { D, me, env } = x;
  const p = await D.first('SELECT * FROM avatar_pics WHERE id=? AND user_id=?', Number(m[1]), me.id);
  if (!p) bad('That picture is gone!');
  const old = (await D.first('SELECT avatar FROM users WHERE id=?', me.id)).avatar;
  await D.run('UPDATE users SET avatar=? WHERE id=?', p.blob_id, me.id);
  if (old && old !== p.blob_id && !(await D.first('SELECT 1 AS x FROM avatar_pics WHERE blob_id=?', old))) await dropBlob(D, old);
  const u = await D.first('SELECT id, username, display, color, bio, status_text, avatar, banner, pronouns FROM users WHERE id=?', me.id);
  await publish(env, await audienceOf(D, me.id), 'user_update', { user: { ...brief(u), bio: u.bio, status_text: u.status_text, banner: u.banner, pronouns: u.pronouns } });
  return json({ me: u });
}
async function picDel(x, m) {
  const { D, me } = x;
  const p = await D.first('SELECT * FROM avatar_pics WHERE id=? AND user_id=?', Number(m[1]), me.id);
  if (!p) return picList(x);
  await D.run('DELETE FROM avatar_pics WHERE id=?', p.id);
  const cur = (await D.first('SELECT avatar FROM users WHERE id=?', me.id)).avatar;
  if (p.blob_id !== cur) await dropBlob(D, p.blob_id);
  return picList(x);
}
routes13.push(
  ['GET', /^\/api\/me\/pictures$/, picList],
  ['POST', /^\/api\/me\/pictures$/, picAdd],
  ['POST', /^\/api\/me\/pictures\/(\d+)\/use$/, picUse],
  ['DELETE', /^\/api\/me\/pictures\/(\d+)$/, picDel],
);
