// Phosphor API, part 7: Reports and moderation. Anyone can report a message, a person, a server or a Discover item. Server moderators handle reports from their own server;
// site admins (the ADMINS list) see every report and have the Admin tools: suspensions with a reason, hiding servers, removing messages and Discover items, and a log of what they did.

import { bad, json, clean, rate, standing, need, can, P, inList, OVERWRITABLE, SM, SM_LIST, SM_ALL, SM_DEFAULT, smCan } from './lib.js';
import { publish, brief, usersById, channelFor, viewers, serverMembers, audit } from './core.js';

const REASONS = ['spam', 'harassment', 'hate', 'sexual', 'violence', 'impersonation', 'self-harm', 'illegal', 'other'];
const MOD_BITS = P.MANAGE_MESSAGES | P.KICK | P.BAN | P.MANAGE_SERVER;
const adminNames = (env) => (env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isAdminUser = (env, me) => adminNames(env).includes(String(me.username).toLowerCase());
function needAdmin(x) { if (!isAdminUser(x.env, x.me)) bad('Admins only!', 403); }
// site mods (the MODS setting, or appointed by a site admin in the app; the Worker marks the request with D.siteMod) may do the moderation half of the Admin tools
// one power from the site mod list (site admins always pass)
function needSM(x, bit) { if (isAdminUser(x.env, x.me)) return; if (x.D.siteMod !== x.me.id || !smCan(x.D, bit)) bad('You do not have that site mod power!', 403); }
function needStaff(x) { if (!isAdminUser(x.env, x.me) && x.D.siteMod !== x.me.id) bad('Site admins and site mods only!', 403); }
const isMod = (st) => !!st && ((st.perms & MOD_BITS) !== 0 || st.owner);
async function adminIds(D, env) {
  const names = adminNames(env);
  if (!names.length) return [];
  return (await D.all(`SELECT id FROM users WHERE lower(username) IN (${inList(names.length)})`, ...names)).map((r) => r.id);
}
// owner and everyone whose roles let them handle reports
async function modsOf(D, sid) {
  const srv = await D.first('SELECT owner_id FROM servers WHERE id=?', sid);
  const roles = (await D.all('SELECT id FROM roles WHERE server_id=? AND (perms & ?) != 0', sid, MOD_BITS | P.ADMIN)).map((r) => r.id);
  const out = new Set(srv ? [srv.owner_id] : []);
  if (roles.length) for (const r of await D.all(`SELECT DISTINCT user_id AS id FROM member_roles WHERE server_id=? AND role_id IN (${inList(roles.length)})`, sid, ...roles)) out.add(r.id);
  return [...out];
}
async function alog(D, admin, action, target = '', detail = '') {
  await D.run('INSERT INTO admin_log(admin_id,action,target,detail,created) VALUES(?,?,?,?,?)', admin, action, String(target).slice(0, 80), String(detail).slice(0, 300), Date.now());
}

export const adminNote = (D, id, action, target, detail) => alog(D, id, action, target, detail);

// ---------- making a report ----------
async function createReport(x) {
  const { D, me, env } = x;
  await rate(D, 'rep:' + me.id, 10, 3600);
  const b = await x.body();
  const kind = ['message', 'user', 'server', 'item'].includes(b.kind) ? b.kind : bad('Pick what you are reporting!');
  const reason = REASONS.includes(b.reason) ? b.reason : bad('Pick a reason!');
  const note = clean(b.note, 500).trim();
  const target = Number(b.target_id);
  if (!Number.isFinite(target) || target <= 0) bad('Nothing to report!');
  let server = null, channel = null, targetUser = null, snapshot = '';
  if (kind === 'message') {
    const msg = await D.first('SELECT * FROM messages WHERE id=?', target);
    if (!msg) bad('That message is already gone!', 404);
    const { ch } = await channelFor(D, me.id, msg.channel_id);
    if (msg.author_id === me.id) bad('You cannot report your own message!');
    server = ch.server_id; channel = ch.id; targetUser = msg.author_id;
    const au = (await usersById(D, [msg.author_id])).get(msg.author_id);
    const files = (await D.all('SELECT b.name FROM msg_files mf JOIN blobs b ON b.id=mf.blob_id WHERE mf.message_id=?', msg.id).catch(() => [])).map((f) => f.name);
    snapshot = ((au ? au.display || au.username : 'Someone') + ': ' + msg.content).slice(0, 700) + (files.length ? ' [files: ' + files.join(', ').slice(0, 120) + ']' : '');
  } else if (kind === 'user') {
    const u = await D.first('SELECT id, username, display FROM users WHERE id=?', target);
    if (!u) bad('No such person!', 404);
    if (u.id === me.id) bad('You cannot report yourself!');
    targetUser = u.id;
    if (b.server_id && (await standing(D, Number(b.server_id), me.id)) && (await standing(D, Number(b.server_id), u.id))) server = Number(b.server_id);
    snapshot = (u.display || u.username) + ' (@' + u.username + ')';
  } else if (kind === 'server') {
    if (!(await standing(D, target, me.id))) bad('You are not in that server!', 403);
    const s = await D.first('SELECT name, owner_id FROM servers WHERE id=?', target);
    server = target; targetUser = s.owner_id; snapshot = 'Server: ' + s.name;
  } else {
    const it = await D.first('SELECT id, kind, name, owner_id FROM discover WHERE id=?', target);
    if (!it) bad('That item is already gone!', 404);
    targetUser = it.owner_id; snapshot = 'Discover ' + it.kind + ': ' + it.name;
  }
  if (await D.first("SELECT 1 AS x FROM reports WHERE reporter_id=? AND kind=? AND target_id=? AND status='open'", me.id, kind, target)) bad('You already reported that: the team will look at it!', 409);
  const row = await D.first('INSERT INTO reports(reporter_id,kind,target_id,target_user_id,server_id,channel_id,snapshot,reason,note,created) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id', me.id, kind, target, targetUser, server, channel, snapshot, reason, note, Date.now());
  // tell the moderators of that server and the admins (a live pop-up if they are online)
  const to = new Set(await adminIds(D, env));
  if (server) for (const id of await modsOf(D, server)) to.add(id);
  to.delete(me.id);
  await publish(env, [...to], 'report_new', { id: row.id, kind, server_id: server, reason });
  return json({ ok: true, id: row.id });
}

async function outReports(D, rows) {
  const users = await usersById(D, rows.flatMap((r) => [r.reporter_id, r.target_user_id, r.resolver_id]).filter(Boolean));
  const names = new Map();
  const sids = [...new Set(rows.map((r) => r.server_id).filter(Boolean))];
  for (const sid of sids) { const s = await D.first('SELECT name FROM servers WHERE id=?', sid); if (s) names.set(sid, s.name); }
  const out = [];
  for (const r of rows) {
    const same = r.target_user_id ? (await D.first("SELECT COUNT(*) AS n FROM reports WHERE target_user_id=? AND id!=?", r.target_user_id, r.id)).n : 0;
    out.push({ id: r.id, kind: r.kind, target_id: r.target_id, reason: r.reason, note: r.note, snapshot: r.snapshot, status: r.status, resolution: r.resolution, created: r.created, resolved: r.resolved,
      server_id: r.server_id, server_name: r.server_id ? names.get(r.server_id) || '' : '', channel_id: r.channel_id, reporter: brief(users.get(r.reporter_id)), target_user: r.target_user_id ? brief(users.get(r.target_user_id)) : null,
      resolver: r.resolver_id ? brief(users.get(r.resolver_id)) : null, others: same });
  }
  return out;
}
async function serverReports(x, m) {
  const { D, me, url } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  if (!isMod(st)) bad('Only moderators can see reports!', 403);
  const done = url.searchParams.get('status') === 'done';
  const rows = await D.all(`SELECT * FROM reports WHERE server_id=? AND status ${done ? "!= 'open'" : "= 'open'"} ORDER BY created DESC LIMIT 100`, sid);
  return json({ reports: await outReports(D, rows) });
}
async function resolveReport(x, m) {
  const { D, me, env } = x;
  const r = await D.first('SELECT * FROM reports WHERE id=?', Number(m[1]));
  if (!r) bad('No such report!', 404);
  const admin = isAdminUser(env, me) || (D.siteMod === me.id && smCan(D, SM.REPORTS));
  if (!admin) {
    if (!r.server_id) bad('Only admins handle that report!', 403);
    if (!isMod(await standing(D, r.server_id, me.id))) bad('Only moderators can handle reports!', 403);
  }
  const b = await x.body();
  const status = ['resolved', 'dismissed', 'open'].includes(b.status) ? b.status : bad('Pick resolved or dismissed!');
  await D.run('UPDATE reports SET status=?, resolver_id=?, resolution=?, resolved=? WHERE id=?', status, status === 'open' ? null : me.id, clean(b.resolution, 300), status === 'open' ? 0 : Date.now(), r.id);
  if (r.server_id) await audit(D, r.server_id, me.id, 'report_' + status, '#' + r.id, r.reason);
  else await alog(D, me.id, 'report_' + status, '#' + r.id, r.reason);
  return json({ ok: true });
}

// ---------- server moderator tools: warnings, purge, lock ----------
async function warnMember(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]), uid = Number(m[2]);
  const st = await standing(D, sid, me.id);
  if (!isMod(st)) bad('Only moderators can warn people!', 403);
  const target = await standing(D, sid, uid);
  if (!target) bad('That person is not in the server!', 404);
  if (uid === me.id || target.owner || (!st.owner && target.top >= st.top)) bad('You cannot warn that person!', 403);
  const reason = clean((await x.body()).reason, 300).trim();
  if (reason.length < 3) bad('Write what the warning is for (at least 3 letters)!');
  await rate(D, 'warn:' + me.id, 30, 3600);
  await D.run('INSERT INTO warnings(server_id,user_id,mod_id,reason,created) VALUES(?,?,?,?,?)', sid, uid, me.id, reason, Date.now());
  await audit(D, sid, me.id, 'warn', String(uid), reason);
  const s = await D.first('SELECT name FROM servers WHERE id=?', sid);
  await publish(env, [uid], 'warned', { server_id: sid, server_name: s.name, reason });
  const n = (await D.first('SELECT COUNT(*) AS n FROM warnings WHERE server_id=? AND user_id=?', sid, uid)).n;
  return json({ ok: true, count: n });
}
async function listWarnings(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]), uid = Number(m[2]);
  if (!isMod(await standing(D, sid, me.id))) bad('Only moderators can see warnings!', 403);
  const rows = await D.all('SELECT * FROM warnings WHERE server_id=? AND user_id=? ORDER BY id DESC LIMIT 50', sid, uid);
  const users = await usersById(D, rows.map((r) => r.mod_id));
  return json({ warnings: rows.map((r) => ({ id: r.id, reason: r.reason, created: r.created, mod: brief(users.get(r.mod_id)) })) });
}
async function deleteWarning(x, m) {
  const { D, me } = x;
  const w = await D.first('SELECT * FROM warnings WHERE id=?', Number(m[1]));
  if (!w) bad('No such warning!', 404);
  if (!isMod(await standing(D, w.server_id, me.id))) bad('Only moderators can remove warnings!', 403);
  await D.run('DELETE FROM warnings WHERE id=?', w.id);
  await audit(D, w.server_id, me.id, 'warn_remove', String(w.user_id));
  return json({ ok: true });
}
async function purge(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_MESSAGES, 'You need to be able to manage messages!');
  await rate(D, 'purge:' + me.id, 30, 3600);
  const b = await x.body();
  const ch = await D.first('SELECT * FROM channels WHERE id=? AND server_id=?', Number(b.channel_id), sid);
  if (!ch) bad('Pick a channel in this server!', 404);
  const count = Math.max(1, Math.min(100, Number(b.count) || 20));
  const who = b.user_id ? Number(b.user_id) : null;
  const rows = who ? await D.all('SELECT id FROM messages WHERE channel_id=? AND author_id=? ORDER BY id DESC LIMIT ?', ch.id, who, count) : await D.all('SELECT id FROM messages WHERE channel_id=? ORDER BY id DESC LIMIT ?', ch.id, count);
  const ids = rows.map((r) => r.id);
  if (!ids.length) return json({ removed: 0, ids: [], channel_id: ch.id });
  const list = inList(ids.length);
  await D.batch([D.stmt(`DELETE FROM reactions WHERE message_id IN (${list})`, ...ids), D.stmt(`DELETE FROM msg_files WHERE message_id IN (${list})`, ...ids), D.stmt(`DELETE FROM messages WHERE id IN (${list})`, ...ids)]);
  await audit(D, sid, me.id, 'purge', ch.name, ids.length + ' messages' + (who ? ' by ' + who : ''));
  const to = await viewers(D, ch);
  // ONE live update for the whole clean-up (a call per message ran into the limit on calls and some people never saw the messages go)
  await publish(env, to, 'messages_purged', { channel_id: ch.id, ids });
  return json({ removed: ids.length, ids, channel_id: ch.id });
}
async function lockChannel(x, m) {
  const { D, me, env } = x;
  const ch = await D.first('SELECT * FROM channels WHERE id=? AND server_id IS NOT NULL', Number(m[1]));
  if (!ch) bad('No such channel!', 404);
  need(await standing(D, ch.server_id, me.id), P.MANAGE_MESSAGES, 'You need to be able to manage messages!');
  const on = !!(await x.body()).locked;
  await D.run('UPDATE channels SET locked=? WHERE id=?', on ? 1 : 0, ch.id);
  const c2 = await D.first('SELECT * FROM channels WHERE id=?', ch.id);
  await audit(D, ch.server_id, me.id, on ? 'channel_lock' : 'channel_unlock', ch.name);
  const { channelOut } = await import('./core.js');
  await publish(env, await viewers(D, c2), 'channel_update', { channel: channelOut(c2) });
  return json({ ok: true, locked: on });
}

// ---------- Admin ----------
async function adminOverview(x) {
  needStaff(x);
  const { D } = x;
  const n = async (q, ...p) => (await D.first(q, ...p)).n;
  return json({
    users: await n('SELECT COUNT(*) AS n FROM users'), servers: await n('SELECT COUNT(*) AS n FROM servers'), channels: await n('SELECT COUNT(*) AS n FROM channels'), messages: await n('SELECT COUNT(*) AS n FROM messages'),
    emojis: await n('SELECT COUNT(*) AS n FROM emojis'), discover: await n('SELECT COUNT(*) AS n FROM discover WHERE public=1'), suspended: await n('SELECT COUNT(*) AS n FROM users WHERE suspended=1'),
    reports_open: await n("SELECT COUNT(*) AS n FROM reports WHERE status='open'"), reports_total: await n('SELECT COUNT(*) AS n FROM reports'), new_users_week: await n('SELECT COUNT(*) AS n FROM users WHERE created > ?', Date.now() - 7 * 864e5),
  });
}
async function adminReports(x) {
  needSM(x, SM.REPORTS);
  const { D, url } = x;
  const st = url.searchParams.get('status') === 'done' ? "status != 'open'" : "status = 'open'";
  const rows = await D.all(`SELECT * FROM reports WHERE ${st} ORDER BY created DESC LIMIT 150`);
  return json({ reports: await outReports(D, rows) });
}
async function adminUsers(x) {
  needSM(x, SM.LOOKUP);   // site mods can look people up (suspend, ban and badges stay admin-only)
  const { D, url } = x;
  const q = '%' + String(url.searchParams.get('q') || '').replace(/[%_\\]/g, ' ').trim().toLowerCase() + '%';
  const rows = await D.all('SELECT id, username, display, created, suspended, banned, suspend_reason, suspend_until, (CASE WHEN ?=1 THEN email ELSE \'\' END) AS email, (SELECT COUNT(*) FROM members m WHERE m.user_id=users.id) AS servers, (SELECT COUNT(*) FROM reports r WHERE r.target_user_id=users.id) AS reports FROM users WHERE lower(username) LIKE ? OR lower(display) LIKE ? ORDER BY suspended DESC, reports DESC, id DESC LIMIT 60', smCan(x.D, SM.EMAILS) ? 1 : 0, q, q);   // email addresses are only for people with that power
  const admins = new Set(adminNames(x.env));
  return json({ users: (await Promise.all(rows.map(async (u) => ({ ...u, suspended: !!u.suspended, banned: !!u.banned, admin: admins.has(u.username.toLowerCase()), messages: (await D.first('SELECT COUNT(*) AS n FROM messages WHERE author_id=?', u.id)).n })))) });
}
async function adminSuspension(x, m) {
  needSM(x, SM.SUSPEND);
  const { D, env, me } = x;
  const id = Number(m[1]);
  const u = await D.first('SELECT id, username, banned FROM users WHERE id=?', id);
  if (!u) bad('No such person!', 404);
  const isAdminMe = isAdminUser(env, me);
  if (id === me.id || adminNames(env).includes(u.username.toLowerCase())) bad('You cannot suspend an admin!', 403);
  // site mods cannot suspend other site mods: only a site admin can
  if (!isAdminMe && ((env.MODS || '').split(',').map((s) => s.trim().toLowerCase()).includes(u.username.toLowerCase()) || (await D.first('SELECT 1 AS x FROM site_mods WHERE user_id=?', id)))) bad('Only a site admin can suspend a site mod!', 403);
  if (u.banned) bad('This account is banned. Use Unban to lift it!', 403);
  const b = await x.body();
  const on = !!b.suspended;
  const reason = clean(b.reason, 200).trim();
  if (on && reason.length < 3) bad('Write the reason for the suspension (at least 3 letters)!');
  // for how long: minutes (1 minute to 5 years); leave it out, or send 0, to suspend until somebody lifts it
  let mins = Math.floor(Number(b.minutes) || 0);
  if (on && mins < 0) bad('Pick a time that is not negative!');
  mins = Math.min(mins, 5 * 365 * 1440);
  const until = on && mins > 0 ? Date.now() + mins * 60000 : 0;
  await D.run('UPDATE users SET suspended=?, suspend_reason=?, suspend_until=? WHERE id=?', on ? 1 : 0, on ? reason : '', until, id);
  if (on) {
    await D.run('DELETE FROM sessions WHERE user_id=?', id);
    try { await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/kick', { method: 'POST', body: JSON.stringify({ uid: id }) }); } catch (e) { /* fine */ }
  }
  await alog(D, me.id, on ? 'suspend' : 'unsuspend', '@' + u.username, reason + (until ? ' (' + mins + ' minutes)' : on ? ' (until lifted)' : ''));
  return json({ ok: true, until });
}
async function adminServers(x) {
  needSM(x, SM.SERVERS);
  const { D, url } = x;
  const q = '%' + String(url.searchParams.get('q') || '').replace(/[%_\\]/g, ' ').trim().toLowerCase() + '%';
  const rows = await D.all('SELECT s.id, s.name, s.description, s.owner_id, s.discoverable, s.admin_hidden, s.created, (SELECT COUNT(*) FROM members m WHERE m.server_id=s.id) AS members, (SELECT COUNT(*) FROM reports r WHERE r.server_id=s.id) AS reports FROM servers s WHERE lower(s.name) LIKE ? ORDER BY reports DESC, s.id DESC LIMIT 60', q);
  const owners = await usersById(D, rows.map((r) => r.owner_id));
  return json({ servers: rows.map((r) => ({ ...r, discoverable: !!r.discoverable, admin_hidden: !!r.admin_hidden, owner: brief(owners.get(r.owner_id)) })) });
}
// site admins appoint and remove site mods (the ones in the MODS setting are fixed and cannot be removed here)
async function adminMods(x) {
  needAdmin(x);
  const { D, env } = x;
  const rows = await D.all('SELECT m.user_id, m.given_by, m.created, m.perms FROM site_mods m ORDER BY m.created DESC');
  const users = await usersById(D, rows.map((r) => r.user_id));
  const fixed = (env.MODS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return json({ mods: rows.map((r) => ({ user: brief(users.get(r.user_id)), created: r.created, perms: r.perms >= 0 ? r.perms : SM_DEFAULT })).filter((r) => r.user), fixed, list: SM_LIST.map(([bit, name, about]) => ({ bit, name, about })), default: SM_DEFAULT });
}
// a site admin chooses what one mod may do (a number made of the bits in SM_LIST)
async function adminModPerms(x, m) {
  needAdmin(x);
  const { D, me } = x;
  const id = Number(m[1]);
  const row = await D.first('SELECT user_id FROM site_mods WHERE user_id=?', id);
  if (!row) bad('That person is not a site mod you appointed!', 404);
  const perms = (Number((await x.body()).perms) | 0) & SM_ALL;
  await D.run('UPDATE site_mods SET perms=? WHERE user_id=?', perms, id);
  await alog(D, me.id, 'mod_powers', '#' + id, String(perms));
  return json({ ok: true, perms });
}
async function adminAddMod(x) {
  needAdmin(x);
  const { D, env, me } = x;
  const name = clean((await x.body()).username, 40).trim().replace(/^@/, '').toLowerCase();
  if (!name) bad('Type the username of the person!');
  const u = await D.first('SELECT id, username FROM users WHERE lower(username)=?', name);
  if (!u) bad('Nobody has that username!', 404);
  if (adminNames(env).includes(u.username.toLowerCase())) bad('That person is already a site admin!');
  await D.run('INSERT OR IGNORE INTO site_mods(user_id, given_by, created) VALUES(?,?,?)', u.id, me.id, Date.now());
  await alog(D, me.id, 'add_site_mod', '@' + u.username);
  return json({ ok: true });
}
async function adminRemoveMod(x, m) {
  needAdmin(x);
  const { D, me } = x;
  const u = await D.first('SELECT id, username FROM users WHERE id=?', Number(m[1]));
  await D.run('DELETE FROM site_mods WHERE user_id=?', Number(m[1]));
  await alog(D, me.id, 'remove_site_mod', u ? '@' + u.username : '#' + m[1]);
  return json({ ok: true });
}
async function adminHideServer(x, m) {
  needSM(x, SM.SERVERS);
  const { D, me } = x;
  const s = await D.first('SELECT id, name FROM servers WHERE id=?', Number(m[1]));
  if (!s) bad('No such server!', 404);
  const hide = !!(await x.body()).hidden;
  await D.run('UPDATE servers SET admin_hidden=?, discoverable=CASE WHEN ?=1 THEN 0 ELSE discoverable END WHERE id=?', hide ? 1 : 0, hide ? 1 : 0, s.id);
  await alog(D, me.id, hide ? 'hide_server' : 'unhide_server', s.name);
  return json({ ok: true });
}
async function adminDeleteMessage(x, m) {
  needSM(x, SM.MESSAGES);
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg) bad('That message is already gone!', 404);
  const ch = await D.first('SELECT * FROM channels WHERE id=?', msg.channel_id);
  await D.batch([D.stmt('DELETE FROM reactions WHERE message_id=?', msg.id), D.stmt('DELETE FROM msg_files WHERE message_id=?', msg.id), D.stmt('DELETE FROM messages WHERE id=?', msg.id)]);
  await alog(D, me.id, 'delete_message', '#' + msg.id, 'by user ' + msg.author_id + ' in ' + (ch ? ch.name || ch.id : '?'));
  if (ch) await publish(env, await viewers(D, ch), 'message_delete', { message_id: msg.id, channel_id: ch.id });
  return json({ ok: true });
}
async function adminDeleteItem(x, m) {
  needSM(x, SM.DISCOVER);
  const { D, me } = x;
  const it = await D.first('SELECT * FROM discover WHERE id=?', Number(m[1]));
  if (!it) bad('That item is already gone!', 404);
  await D.batch([D.stmt('DELETE FROM library WHERE item_id=?', it.id), D.stmt('DELETE FROM discover WHERE id=?', it.id)]);
  await alog(D, me.id, 'remove_discover_' + it.kind, it.name, 'by user ' + it.owner_id);
  return json({ ok: true });
}
async function adminLog(x) {
  needSM(x, SM.LOG);
  const { D } = x;
  const rows = await D.all('SELECT * FROM admin_log ORDER BY id DESC LIMIT 150');
  const users = await usersById(D, rows.map((r) => r.admin_id));
  return json({ log: rows.map((r) => ({ id: r.id, action: r.action, target: r.target, detail: r.detail, created: r.created, admin: brief(users.get(r.admin_id)) })) });
}
// report counts for the bell/badge: how many open reports wait for me
async function reportCount(x) {
  const { D, me, env } = x;
  let n = 0;
  if (isAdminUser(env, me) || (D.siteMod === me.id && smCan(D, SM.REPORTS))) n = (await D.first("SELECT COUNT(*) AS n FROM reports WHERE status='open'")).n;
  else {
    const servers = (await D.all('SELECT server_id FROM members WHERE user_id=?', me.id)).map((r) => r.server_id);
    const mine = [];
    for (const sid of servers) if (isMod(await standing(D, sid, me.id))) mine.push(sid);
    if (mine.length) n = (await D.first(`SELECT COUNT(*) AS n FROM reports WHERE status='open' AND server_id IN (${inList(mine.length)})`, ...mine)).n;
  }
  return json({ open: n });
}

async function adminServerFull(x, m) {
  needSM(x, SM.SERVERS);
  const { D, me } = x;
  const s = await D.first('SELECT * FROM servers WHERE id=?', Number(m[1]));
  if (!s) bad('No such server!', 404);
  const st = await standing(D, s.id, me.id);
  const { serverOut, channelOut, roleOut } = await import('./core.js');
  const chans = await D.all('SELECT * FROM channels WHERE server_id=? ORDER BY position, id', s.id);
  const roles = await D.all('SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id', s.id);
  const emojis = await D.all('SELECT id, server_id, name, blob_id, animated FROM emojis WHERE server_id=? ORDER BY name', s.id);
  return json({ server: { ...serverOut(s), channels: chans.map(channelOut), roles: roles.map(roleOut), my: { nick: st.nick, perms: st.perms, role_ids: st.roleIds, owner: true, timeout: 0 } }, emojis });
}

// ---------- drag and drop ordering: channels (and the category they sit in) and roles ----------
async function reorderChannels(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const items = Array.isArray(b.channels) ? b.channels.slice(0, 300) : [];
  if (!items.length) bad('Nothing to order!');
  const have = new Map((await D.all("SELECT id, category, position FROM channels WHERE server_id=? AND type!='thread'", sid)).map((r) => [r.id, r]));
  const stmts = [];
  const seen = new Set();
  items.forEach((it, i) => {
    const id = Number(it.id);
    if (!have.has(id) || seen.has(id)) return;
    seen.add(id);
    const cat = clean(it.category, 40).trim() || have.get(id).category;
    stmts.push(D.stmt('UPDATE channels SET category=?, position=? WHERE id=? AND server_id=?', cat, i, id, sid));
  });
  if (!stmts.length) bad('Those channels are not in this server!');
  await D.batch(stmts);
  await audit(D, sid, me.id, 'channels_reorder', String(stmts.length) + ' channels');
  const { channelOut } = await import('./core.js');
  const rows = await D.all("SELECT * FROM channels WHERE server_id=? AND type!='thread' ORDER BY position, id", sid);
  await publish(env, await serverMembers(D, sid), 'channels_reorder', { server_id: sid, channels: rows.map(channelOut) });
  return json({ ok: true });
}
async function reorderRoles(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_ROLES, 'You need to be able to manage roles!');
  const b = await x.body();
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number);
  const roles = (await D.all('SELECT id, position, is_default FROM roles WHERE server_id=? ORDER BY position DESC, id', sid)).filter((r) => !r.is_default);
  if (ids.length !== roles.length || !roles.every((r) => ids.includes(r.id))) bad('Send every role once, from the top of the list to the bottom!');
  // new positions: the top of the list is the biggest number (the Everyone role stays at 0)
  const next = new Map(ids.map((id, i) => [id, ids.length - i]));
  const changed = roles.filter((r) => next.get(r.id) !== r.position);
  if (!changed.length) return json({ ok: true });
  if (!st.owner) {
    // you can only shuffle roles that are below your own top role, and nothing can end up at or above it
    for (const r of changed) {
      if (r.position >= st.top || next.get(r.id) >= st.top) bad('You can only move roles that are below your highest role!', 403);
    }
  }
  await D.batch(changed.map((r) => D.stmt('UPDATE roles SET position=? WHERE id=? AND server_id=?', next.get(r.id), r.id, sid)));
  await audit(D, sid, me.id, 'roles_reorder', String(changed.length) + ' roles');
  const { roleOut } = await import('./core.js');
  const rows = await D.all('SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id', sid);
  const to = await serverMembers(D, sid);
  for (const r of rows) await publish(env, to, 'role_update', { role: roleOut(r) });
  return json({ ok: true });
}

// ---------- categories: a category is just the name its channels share, so renaming, moving and deleting one changes those channels ----------
async function sendChannels(x, sid) {
  const { D, env } = x;
  const { channelOut } = await import('./core.js');
  const rows = await D.all("SELECT * FROM channels WHERE server_id=? AND type!='thread' ORDER BY position, id", sid);
  await publish(env, await serverMembers(D, sid), 'channels_reorder', { server_id: sid, channels: rows.map(channelOut) });
}
const catName = (v) => clean(v, 40).trim();
async function renameCategory(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const from = catName(b.name), to = catName(b.new_name);
  if (!to) bad('Give the category a name!');
  if (!(await D.first("SELECT 1 AS x FROM channels WHERE server_id=? AND category=? AND type!='thread'", sid, from))) bad('There is no category with that name!', 404);
  await D.run('UPDATE channels SET category=? WHERE server_id=? AND category=?', to, sid, from);
  if (to !== from) await D.run("UPDATE OR REPLACE perm_overwrites SET ref=? WHERE server_id=? AND scope='category' AND ref=?", to, sid, from);
  await audit(D, sid, me.id, 'category_rename', from + ' to ' + to);
  await sendChannels(x, sid);
  return json({ ok: true });
}
async function moveCategory(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const name = catName(b.name), dir = Number(b.dir) < 0 ? -1 : 1;
  const rows = await D.all("SELECT id, category FROM channels WHERE server_id=? AND type!='thread' ORDER BY position, id", sid);
  const groups = [];
  for (const r of rows) { let g = groups.find((x) => x.name === r.category); if (!g) groups.push((g = { name: r.category, ids: [] })); g.ids.push(r.id); }
  const i = groups.findIndex((g) => g.name === name);
  if (i < 0) bad('There is no category with that name!', 404);
  const j = i + dir;
  if (j < 0 || j >= groups.length) return json({ ok: true });
  [groups[i], groups[j]] = [groups[j], groups[i]];
  const stmts = [];
  let pos = 0;
  for (const g of groups) for (const id of g.ids) stmts.push(D.stmt('UPDATE channels SET position=? WHERE id=? AND server_id=?', pos++, id, sid));
  await D.batch(stmts);
  await audit(D, sid, me.id, 'category_move', name + (dir < 0 ? ' up' : ' down'));
  await sendChannels(x, sid);
  return json({ ok: true });
}
async function deleteCategory(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const name = catName(b.name), to = catName(b.move_to);
  if (!to || to === name) bad('Pick another category for the channels to move into!');
  if (!(await D.first("SELECT 1 AS x FROM channels WHERE server_id=? AND category=? AND type!='thread'", sid, to))) bad('That category does not exist!', 404);
  await D.run('UPDATE channels SET category=? WHERE server_id=? AND category=?', to, sid, name);
  await D.run("DELETE FROM perm_overwrites WHERE server_id=? AND scope='category' AND ref=?", sid, name);
  await audit(D, sid, me.id, 'category_delete', name + ' into ' + to);
  await sendChannels(x, sid);
  return json({ ok: true });
}

// channel and category permissions: allow or deny a role (or one person) some powers in one channel, or in every channel of a category
async function listOverwrites(x, m) {
  const { D, me, url } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const scope = url.searchParams.get('scope') === 'category' ? 'category' : 'channel', ref = clean(url.searchParams.get('ref'), 60);
  const rows = await D.all('SELECT target_type, target_id, allow, deny FROM perm_overwrites WHERE server_id=? AND scope=? AND ref=?', sid, scope, ref);
  return json({ overwrites: rows });
}
async function setOverwrite(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const scope = b.scope === 'category' ? 'category' : 'channel', ref = clean(String(b.ref == null ? '' : b.ref), 60);
  const type = b.target_type === 'member' ? 'member' : 'role', tid = Number(b.target_id);
  if (!ref || !tid) bad('Pick who this is for!');
  if (scope === 'channel' && !(await D.first('SELECT 1 AS x FROM channels WHERE id=? AND server_id=?', Number(ref), sid))) bad('No such channel!', 404);
  if (scope === 'category' && !(await D.first('SELECT 1 AS x FROM channels WHERE server_id=? AND category=?', sid, ref))) bad('No such category!', 404);
  if (type === 'role' && !(await D.first('SELECT 1 AS x FROM roles WHERE id=? AND server_id=?', tid, sid))) bad('No such role!', 404);
  if (type === 'member' && !(await D.first('SELECT 1 AS x FROM members WHERE user_id=? AND server_id=?', tid, sid))) bad('That person is not in this server!', 404);
  let allow = (Number(b.allow) || 0) & OVERWRITABLE, deny = (Number(b.deny) || 0) & OVERWRITABLE;
  allow &= ~deny;
  if (!allow && !deny) await D.run('DELETE FROM perm_overwrites WHERE server_id=? AND scope=? AND ref=? AND target_type=? AND target_id=?', sid, scope, ref, type, tid);
  else await D.run('INSERT OR REPLACE INTO perm_overwrites(server_id, scope, ref, target_type, target_id, allow, deny) VALUES(?,?,?,?,?,?,?)', sid, scope, ref, type, tid, allow, deny);
  await audit(D, sid, me.id, 'permissions', scope + ' ' + ref + ' ' + type + ' ' + tid);
  return json({ ok: true });
}

export const routes7 = [
  ['GET', /^\/api\/servers\/(\d+)\/overwrites$/, listOverwrites],
  ['PUT', /^\/api\/servers\/(\d+)\/overwrites$/, setOverwrite],
  ['POST', /^\/api\/servers\/(\d+)\/categories\/rename$/, renameCategory],
  ['POST', /^\/api\/servers\/(\d+)\/categories\/move$/, moveCategory],
  ['POST', /^\/api\/servers\/(\d+)\/categories\/delete$/, deleteCategory],
  ['PUT', /^\/api\/servers\/(\d+)\/channels\/order$/, reorderChannels],
  ['PUT', /^\/api\/servers\/(\d+)\/roles\/order$/, reorderRoles],
  ['GET', /^\/api\/admin\/servers\/(\d+)\/full$/, adminServerFull],
  ['POST', /^\/api\/reports$/, createReport],
  ['GET', /^\/api\/reports\/count$/, reportCount],
  ['GET', /^\/api\/servers\/(\d+)\/reports$/, serverReports],
  ['PATCH', /^\/api\/reports\/(\d+)$/, resolveReport],
  ['POST', /^\/api\/servers\/(\d+)\/members\/(\d+)\/warn$/, warnMember],
  ['GET', /^\/api\/servers\/(\d+)\/members\/(\d+)\/warnings$/, listWarnings],
  ['DELETE', /^\/api\/warnings\/(\d+)$/, deleteWarning],
  ['POST', /^\/api\/servers\/(\d+)\/purge$/, purge],
  ['PUT', /^\/api\/channels\/(\d+)\/lock$/, lockChannel],
  ['GET', /^\/api\/admin\/overview$/, adminOverview],
  ['GET', /^\/api\/admin\/reports$/, adminReports],
  ['GET', /^\/api\/admin\/users$/, adminUsers],
  ['POST', /^\/api\/admin\/users\/(\d+)\/suspension$/, adminSuspension],
  ['GET', /^\/api\/admin\/servers$/, adminServers],
  ['GET', /^\/api\/admin\/mods$/, adminMods],
  ['POST', /^\/api\/admin\/mods$/, adminAddMod],
  ['DELETE', /^\/api\/admin\/mods\/(\d+)$/, adminRemoveMod],
  ['PATCH', /^\/api\/admin\/mods\/(\d+)$/, adminModPerms],
  ['POST', /^\/api\/admin\/servers\/(\d+)\/hide$/, adminHideServer],
  ['DELETE', /^\/api\/admin\/messages\/(\d+)$/, adminDeleteMessage],
  ['DELETE', /^\/api\/admin\/discover\/(\d+)$/, adminDeleteItem],
  ['GET', /^\/api\/admin\/log$/, adminLog],
];
