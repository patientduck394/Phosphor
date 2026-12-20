// Phosphor API, part 19: Server Tags (a short tag with an icon that a server hands out and members wear after their name), statuses that run out,
// adding a person to a server straight from the staff tools (a site mod can even make it look like the owner invited them), and deleting your own account.
import { bad, json, clean, standing, need, P, rate, checkPw, imageFromDataUrl, saveBlob, dropBlob, smCan, SM } from './lib.js';
import { publish, brief, serverMembers, serverOut, audienceOf, tagOut } from './core.js';
import { purgeServer, sys } from './api.js';
import { adminNote } from './api7.js';

// ---------- statuses that run out ----------
let lastSweep = 0;
export function sweepStatuses(env, D) {
  const now = Date.now();
  if (now - lastSweep < 30000) return;
  lastSweep = now;
  (async () => {
    const rows = await D.all("SELECT id FROM users WHERE status_until>0 AND status_until<=? AND status_text!=''", now);
    if (!rows.length) { await D.run('UPDATE users SET status_until=0 WHERE status_until>0 AND status_until<=?', now); return; }
    await D.run("UPDATE users SET status_text='', status_until=0 WHERE status_until>0 AND status_until<=?", now);
    for (const r of rows.slice(0, 40)) {
      const u = await D.first('SELECT id, username, display, color, avatar, banner, bio, pronouns, status_text FROM users WHERE id=?', r.id);
      if (u) await publish(env, await audienceOf(D, u.id), 'user_update', { user: { ...brief(u), bio: u.bio, status_text: '', banner: u.banner, pronouns: u.pronouns } }).catch(() => {});
    }
  })().catch((e) => console.log('status sweep', String(e.message).slice(0, 80)));
}

// ---------- Server Tags ----------
export const PRESET_ICONS = ['star', 'heart', 'flame', 'bolt', 'crown', 'shield', 'sword', 'swords', 'gem', 'diamond', 'leaf', 'sprout', 'moon', 'sun', 'cat', 'dog', 'bird', 'fish', 'ghost', 'skull', 'rocket', 'sparkles', 'wand', 'trophy', 'target', 'gamepad', 'headphones', 'palette', 'camera', 'globe', 'coffee', 'cake', 'smile', 'compass', 'key', 'book', 'code', 'cloud', 'flag', 'anchor'];
const TAG_RE = /^[A-Za-z0-9]{3,5}$/;
async function setServerTag(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can change its tag!');
  const b = await x.body(256 * 1024);
  const s = await D.first('SELECT * FROM servers WHERE id=?', sid);
  if (!s) bad('No such server!', 404);
  const tag = clean(b.tag, 8).trim().toUpperCase();
  if (tag && !TAG_RE.test(tag)) bad('A tag is 3 to 5 letters or numbers!');
  const tagColor = b.color === undefined ? (s.tag_color || '') : String(b.color).toLowerCase();
  if (tagColor && !/^#[0-9a-f]{6}$/.test(tagColor)) bad('Choose a valid tag color!');
  let icon = s.tag_icon || '';
  if (b.icon !== undefined) {
    const old = /^b:(\d+)$/.exec(icon);
    if (!b.icon) icon = '';
    else if (/^p:[a-z0-9-]+$/.test(b.icon) && PRESET_ICONS.includes(b.icon.slice(2))) icon = b.icon;
    else if (typeof b.icon === 'string' && b.icon.startsWith('data:')) {
      const { bytes, mime } = imageFromDataUrl(b.icon, 48 * 1024);
      icon = 'b:' + (await saveBlob(D, { kind: 'tag', mime, name: 'tag', owner: me.id, bytes }));
    } else bad('Pick one of the icons, or upload a small picture!');
    if (old && old[1] !== (/^b:(\d+)$/.exec(icon) || [])[1]) await dropBlob(D, Number(old[1])).catch(() => {});
  }
  await D.run('UPDATE servers SET tag=?, tag_icon=?, tag_color=? WHERE id=?', tag, tag ? icon : '', tag ? tagColor : '', sid);
  if (!tag) await D.run('UPDATE users SET tag_server=NULL WHERE tag_server=?', sid);
  const row = await D.first('SELECT * FROM servers WHERE id=?', sid);
  const people = await serverMembers(D, sid);
  await publish(env, people, 'server_update', { server: serverOut(row) });
  // everyone who wears this tag gets their new look (the live list of people refreshes with it)
  await publish(env, people, 'tag_update', { server_id: sid, tag: tag ? { t: tag, i: row.tag_icon, c: row.tag_color } : null });
  return json({ server: serverOut(row) });
}
// wear the tag of one of your servers (or none)
async function wearTag(x) {
  const { D, me, env } = x;
  const b = await x.body();
  let sid = b.server_id == null || b.server_id === '' ? null : Number(b.server_id);
  if (sid) {
    const s = await D.first("SELECT id, tag FROM servers WHERE id=? AND tag!=''", sid);
    if (!s) bad('That server has no tag yet!', 404);
    if (!(await D.first('SELECT 1 AS x FROM members WHERE server_id=? AND user_id=?', sid, me.id))) bad('You can only wear the tag of a server you are in!', 403);
  } else sid = null;
  await D.run('UPDATE users SET tag_server=? WHERE id=?', sid, me.id);
  const u = await D.first('SELECT u.id, u.username, u.display, u.color, u.avatar, u.bot, s.tag, s.tag_icon, s.tag_color FROM users u LEFT JOIN servers s ON s.id=u.tag_server WHERE u.id=?', me.id);
  await publish(env, await audienceOf(D, me.id), 'user_update', { user: { ...brief(u), tag: tagOut(u) || null, tag_server: sid } });
  return json({ tag_server: sid, tag: tagOut(u) || null });
}

// ---------- adding a person to a server ----------
// Site admins, and site mods with the "Add people to servers" power, can put anyone in a server. With the "Add as the owner" power (or as an admin) the person is recorded as
// invited by the server's owner, and the welcome message says so; the real person who did it is always in the admin log.
async function addMember(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  if (!smCan(D, SM.ADD_MEMBERS)) bad('You need the site mod power "Add people to servers" for this!', 403);
  const s = await D.first('SELECT id, name, owner_id FROM servers WHERE id=?', sid);
  if (!s) bad('No such server!', 404);
  const b = await x.body();
  const name = clean(b.username, 40).trim().replace(/^@/, '');
  const target = b.user_id ? await D.first('SELECT id, username, display, color, avatar, suspended FROM users WHERE id=?', Number(b.user_id)) : await D.first('SELECT id, username, display, color, avatar, suspended FROM users WHERE lower(username)=lower(?)', name);
  if (!target) bad('Nobody has that username!', 404);
  if (target.suspended) bad('That account is suspended!', 403);
  if (await D.first('SELECT 1 AS x FROM members WHERE server_id=? AND user_id=?', sid, target.id)) bad('They are already in that server!');
  if ((await D.first('SELECT COUNT(*) AS n FROM members WHERE user_id=?', target.id)).n >= 100) bad('That person is already in 100 servers!');
  const asOwner = !!b.as_owner;
  if (asOwner && !smCan(D, SM.PRETEND_OWNER)) bad('You need the site mod power "Add as the owner" for that!', 403);
  // a ban in the server is lifted by adding the person on purpose
  await D.run('DELETE FROM bans WHERE server_id=? AND user_id=?', sid, target.id);
  await D.run('INSERT INTO members(server_id,user_id,joined,invited_by,added_by) VALUES(?,?,?,?,?)', sid, target.id, Date.now(), asOwner ? s.owner_id : null, me.id);
  await adminNote(D, me.id, 'add_member', '@' + target.username + ' -> ' + s.name, asOwner ? 'shown as invited by the owner' : 'added by staff').catch(() => {});
  const owner = asOwner ? await D.first('SELECT display, username FROM users WHERE id=?', s.owner_id) : null;
  await sys(x, sid, asOwner ? `Welcome, ${target.display || target.username}! ${owner ? owner.display || owner.username : 'The owner'} invited them.` : `Welcome, ${target.display || target.username}! They were added to the server.`).catch(() => {});
  await publish(env, await serverMembers(D, sid), 'member_add', { server_id: sid, user: { ...brief(target), nick: '', role_ids: [], status: 'offline' } });
  await publish(env, [target.id], 'server_added', { server_id: sid });
  return json({ ok: true, user: brief(target) });
}

// ---------- deleting or archiving your own account ----------
// Delete wipes the account. Archive hides it exactly like a deleted one (others see "Deleted user", it cannot sign in) but keeps one snapshot in archived_accounts,
// which site mods with the "Archived accounts" power can see, restore or delete for good.
async function closeAccount(x, archive) {
  const { D, me, env } = x;
  await rate(D, 'delacct:' + me.id, 5, 3600);
  const b = await x.body();
  const row = await D.first('SELECT * FROM users WHERE id=?', me.id);
  if (!row || !(await checkPw(String(b.password || ''), row.pw))) bad('That password does not match!', 401);
  if (String(b.confirm || '').trim().toLowerCase() !== row.username.toLowerCase()) bad('Type your username to confirm!');
  if ((env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).includes(row.username.toLowerCase())) bad('Site admin accounts are set in the Worker settings, so they cannot be ' + (archive ? 'archived' : 'deleted') + ' here!', 403);
  const id = me.id;
  // servers you own: they go to their longest-standing member, or disappear when nobody else is in them
  for (const s of await D.all('SELECT * FROM servers WHERE owner_id=?', id)) {
    const next = await D.first('SELECT user_id FROM members WHERE server_id=? AND user_id!=? ORDER BY joined LIMIT 1', s.id, id);
    if (next) {
      await D.run('UPDATE servers SET owner_id=? WHERE id=?', next.user_id, s.id);
      await sys({ D, me, env }, s.id, 'The owner closed their account, so this server now belongs to a member who has been here the longest.').catch(() => {});
    } else await purgeServer(D, env, s);
  }
  const audience = await audienceOf(D, id);
  if (archive) {
    const snap = {
      user: row,
      members: await D.all('SELECT * FROM members WHERE user_id=?', id), roles: await D.all('SELECT server_id, role_id FROM member_roles WHERE user_id=?', id),
      friends: await D.all('SELECT user_id, other_id, state, created FROM friends WHERE user_id=? OR other_id=?', id, id), dms: (await D.all('SELECT channel_id FROM dm_members WHERE user_id=?', id)).map((r) => r.channel_id),
    };
    await D.run('INSERT INTO archived_accounts(id, username, display, email, created, archived, data) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, archived=excluded.archived, username=excluded.username, display=excluded.display, email=excluded.email', id, row.username, row.display || '', row.email || '', row.created || 0, Date.now(), JSON.stringify(snap));
  }
  const pics = archive ? [] : (await D.all('SELECT blob_id FROM avatar_pics WHERE user_id=?', id)).map((r) => r.blob_id);
  const q = (sql, ...a) => D.stmt(sql, ...a);
  const stmts = [
    q('DELETE FROM sessions WHERE user_id=?', id), q('DELETE FROM member_roles WHERE user_id=?', id), q('DELETE FROM members WHERE user_id=?', id),
    q('DELETE FROM friends WHERE user_id=? OR other_id=?', id, id), q('DELETE FROM muted WHERE user_id=?', id), q('DELETE FROM dm_members WHERE user_id=?', id), q('DELETE FROM voice_states WHERE user_id=?', id),
    q('DELETE FROM site_mods WHERE user_id=?', id), q('DELETE FROM users WHERE id=?', id),
  ];
  if (!archive) stmts.push(q('DELETE FROM settings WHERE user_id=?', id), q('DELETE FROM reads WHERE user_id=?', id), q('DELETE FROM notebook WHERE user_id=?', id), q('DELETE FROM saved WHERE user_id=?', id), q('DELETE FROM favs WHERE user_id=?', id), q('DELETE FROM fav_cats WHERE user_id=?', id), q('DELETE FROM library WHERE user_id=?', id), q('DELETE FROM reactions WHERE user_id=?', id), q('DELETE FROM poll_votes WHERE user_id=?', id), q('DELETE FROM event_interest WHERE user_id=?', id), q('DELETE FROM user_notes WHERE user_id=? OR target_id=?', id, id), q('DELETE FROM avatar_pics WHERE user_id=?', id), q('UPDATE discover SET owner_id=0 WHERE owner_id=?', id));
  await D.batch(stmts);
  if (!archive) for (const bl of [row.avatar, ...pics]) if (bl) await dropBlob(D, bl).catch(() => {});
  await publish(env, audience, 'user_gone', { user_id: id }).catch(() => {});
  try { await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/kick', { method: 'POST', body: JSON.stringify({ uid: id }) }); } catch (e) { /* fine */ }
  return json({ ok: true, archived: !!archive }, 200, { 'set-cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
}
const deleteAccount = (x) => closeAccount(x, false);
const archiveAccount = (x) => closeAccount(x, true);

// ---------- the archive, for site mods ----------
function needBit(x, bit, what) { if (!smCan(x.D, bit)) bad('You need the site mod power "' + what + '" for that!', 403); }
async function listArchive(x) {
  needBit(x, SM.ARCHIVES, 'Archived accounts');
  const { D } = x;
  const showMail = smCan(D, SM.EMAILS);
  const rows = await D.all('SELECT id, username, display, email, created, archived, data FROM archived_accounts ORDER BY archived DESC LIMIT 300');
  return json({ accounts: rows.map((r) => { let d = {}; try { d = JSON.parse(r.data); } catch (e) { d = {}; } return { id: r.id, username: r.username, display: r.display, email: showMail ? r.email : '', created: r.created, archived: r.archived, servers: (d.members || []).length, friends: (d.friends || []).length, bio: d.user ? String(d.user.bio || '').slice(0, 120) : '' }; }) });
}
async function restoreArchived(x, m) {
  needBit(x, SM.ARCHIVES, 'Archived accounts');
  const { D, me } = x, id = Number(m[1]);
  const row = await D.first('SELECT * FROM archived_accounts WHERE id=?', id);
  if (!row) bad('That archived account is gone!', 404);
  let d; try { d = JSON.parse(row.data); } catch (e) { bad('That archive entry is damaged!', 500); }
  const u = d.user || {};
  let username = row.username;
  if (await D.first('SELECT 1 AS x FROM users WHERE lower(username)=lower(?)', username)) username = (username + '_' + id).slice(0, 32);
  let email = row.email || '';
  if (email && (await D.first('SELECT 1 AS x FROM users WHERE lower(email)=?', email.toLowerCase()))) email = '';
  const cols = Object.keys(u).filter((k) => /^[a-z_]+$/.test(k));
  const vals = cols.map((k) => (k === 'username' ? username : k === 'email' ? email : k === 'suspended' ? 0 : k === 'tag_server' ? null : u[k]));
  await D.run(`INSERT INTO users(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...vals);
  for (const mb of d.members || []) {
    if (!(await D.first('SELECT 1 AS x FROM servers WHERE id=?', mb.server_id))) continue;
    const mc = Object.keys(mb).filter((k) => /^[a-z_]+$/.test(k));
    await D.run(`INSERT OR IGNORE INTO members(${mc.join(',')}) VALUES(${mc.map(() => '?').join(',')})`, ...mc.map((k) => mb[k])).catch(() => {});
  }
  for (const r of d.roles || []) if (await D.first('SELECT 1 AS x FROM roles WHERE id=?', r.role_id)) await D.run('INSERT OR IGNORE INTO member_roles(server_id,user_id,role_id) VALUES(?,?,?)', r.server_id, id, r.role_id).catch(() => {});
  for (const f of d.friends || []) { const other = f.user_id === id ? f.other_id : f.user_id; if (await D.first('SELECT 1 AS x FROM users WHERE id=?', other)) await D.run('INSERT OR IGNORE INTO friends(user_id,other_id,state,created) VALUES(?,?,?,?)', f.user_id, f.other_id, f.state, f.created).catch(() => {}); }
  for (const c of d.dms || []) if (await D.first('SELECT 1 AS x FROM channels WHERE id=?', c)) await D.run('INSERT OR IGNORE INTO dm_members(channel_id,user_id) VALUES(?,?)', c, id).catch(() => {});
  await D.run('DELETE FROM archived_accounts WHERE id=?', id);
  await adminNote(D, me.id, 'archive_restore', '@' + username, username !== row.username ? 'name was taken, restored as ' + username : '').catch(() => {});
  return json({ ok: true, username });
}
async function dropArchived(x, m) {
  needBit(x, SM.ARCHIVES, 'Archived accounts');
  const { D, me } = x, id = Number(m[1]);
  const row = await D.first('SELECT * FROM archived_accounts WHERE id=?', id);
  if (!row) bad('That archived account is gone!', 404);
  let d = {}; try { d = JSON.parse(row.data); } catch (e) { d = {}; }
  const u = d.user || {};
  await D.batch([D.stmt('DELETE FROM archived_accounts WHERE id=?', id), D.stmt('DELETE FROM settings WHERE user_id=?', id), D.stmt('DELETE FROM notebook WHERE user_id=?', id), D.stmt('DELETE FROM saved WHERE user_id=?', id), D.stmt('DELETE FROM favs WHERE user_id=?', id), D.stmt('DELETE FROM fav_cats WHERE user_id=?', id), D.stmt('DELETE FROM library WHERE user_id=?', id), D.stmt('DELETE FROM avatar_pics WHERE user_id=?', id)]);
  if (u.avatar) await dropBlob(D, u.avatar).catch(() => {});
  await adminNote(D, me.id, 'archive_delete', '@' + row.username, '').catch(() => {});
  return json({ ok: true });
}

export const routes19 = [
  ['PUT', /^\/api\/servers\/(\d+)\/tag$/, setServerTag],
  ['PUT', /^\/api\/me\/tag$/, wearTag],
  ['POST', /^\/api\/servers\/(\d+)\/add-member$/, addMember],
  ['POST', /^\/api\/me\/delete$/, deleteAccount],
  ['POST', /^\/api\/me\/archive$/, archiveAccount],
  ['GET', /^\/api\/admin\/archive$/, listArchive],
  ['POST', /^\/api\/admin\/archive\/(\d+)\/restore$/, restoreArchived],
  ['DELETE', /^\/api\/admin\/archive\/(\d+)$/, dropArchived],
];
