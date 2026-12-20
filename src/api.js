// Phosphor API, part 1: accounts, the first screen of data, servers, channels and messages.
// Every route is  [method, pattern, handler(x, match)]  where x = { env, D, req, url, me, body() }.

import { runBotsFor } from './api20.js';
import { recordMarks, refuseIfBanned } from './api16.js';
import { rememberOthers } from './api17.js';
import { SM, smCan, SM_ALL, SM_DEFAULT, bypassesAutomod, bad, json, clean, cleanName, isColor, USERNAME, hashPw, checkPw, newSession, cookie, rate, inList, standing, need, can, P, ALL_PERMS, DEFAULT_PERMS, channelVisible, saveBlob, dropBlob, imageFromDataUrl, sha256, readJson, cleanSplash } from './lib.js';
import { tagOut, publish, brief, usersById, audienceOf, channelFor, viewers, serverMembers, channelOut, serverOut, roleOut, hydrate, mentionsOf, mentionTargets, audit, onlineOf } from './core.js';
import { badgeMap } from './api10.js';

const NO_NAMES = new Set(['admin', 'administrator', 'system', 'phosphor', 'everyone', 'here', 'deleted', 'root', 'support']);
// an old profile picture is only thrown away when it is not saved in the picture collection
async function dropAvatar(D, id) { if (!id) return; if (await D.first('SELECT 1 AS x FROM avatar_pics WHERE blob_id=?', id)) return; await dropBlob(D, id); }
const ic = (v) => (typeof v === 'string' ? v.slice(0, 40) : '');

// ---------- the first screen of data ----------
async function bootstrap(x) {
  if (x.me) await recordMarks(x, x.me.id).catch(() => { });
  const { D, me } = x;
  const u = await D.first('SELECT id, username, display, color, bio, status_text, status_until, tag_server, avatar, banner, pronouns, created, email FROM users WHERE id=?', me.id);
  const servers = await D.all('SELECT s.* FROM servers s JOIN members m ON m.server_id=s.id WHERE m.user_id=? ORDER BY m.joined', me.id);
  const out = [];
  const emojis = [];
  for (const s of servers) {
    const st = await standing(D, s.id, me.id);
    const chans = (await D.all('SELECT * FROM channels WHERE server_id=? ORDER BY position, id', s.id)).filter((c) => channelVisible(c, st));
    const roles = await D.all('SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id', s.id);
    out.push({ ...serverOut(s), channels: chans.map(channelOut), roles: roles.map(roleOut), my: { nick: st.nick, perms: st.perms, role_ids: st.roleIds, owner: st.owner, timeout: st.timeout } });
    for (const e of await D.all('SELECT id, server_id, name, blob_id, animated FROM emojis WHERE server_id=? ORDER BY name', s.id)) emojis.push(e);
  }
  const dmRows = await D.all("SELECT c.* FROM channels c JOIN dm_members d ON d.channel_id=c.id WHERE d.user_id=? AND c.type IN ('dm','group') ORDER BY c.last_message DESC", me.id);
  const dms = [];
  for (const c of dmRows) {
    const members = (await D.all('SELECT user_id AS id FROM dm_members WHERE channel_id=?', c.id)).map((r) => r.id);
    const us = await usersById(D, members);
    dms.push({ ...channelOut(c), members: members.map((id) => brief(us.get(id))) });
  }
  const reads = {};
  for (const r of await D.all('SELECT channel_id, last_id, mentions FROM reads WHERE user_id=?', me.id)) reads[r.channel_id] = { last_id: r.last_id, mentions: r.mentions };
  // how many messages are waiting in each channel (from other people, after what you last read; in a server you never opened a channel of, only those since you joined)
  const waiting = [
    ...(await D.all("SELECT m.channel_id AS id, COUNT(*) AS n FROM messages m JOIN channels c ON c.id=m.channel_id JOIN members mb ON mb.server_id=c.server_id AND mb.user_id=? LEFT JOIN reads r ON r.channel_id=m.channel_id AND r.user_id=mb.user_id WHERE m.author_id!=? AND m.kind='msg' AND m.id > COALESCE(r.last_id,0) AND (r.channel_id IS NOT NULL OR m.created > mb.joined) GROUP BY m.channel_id", me.id, me.id).catch(() => [])),
    ...(await D.all("SELECT m.channel_id AS id, COUNT(*) AS n FROM messages m JOIN dm_members d ON d.channel_id=m.channel_id AND d.user_id=? LEFT JOIN reads r ON r.channel_id=m.channel_id AND r.user_id=d.user_id WHERE m.author_id!=? AND m.kind='msg' AND m.id > COALESCE(r.last_id,0) GROUP BY m.channel_id", me.id, me.id).catch(() => [])),
  ];
  for (const w of waiting) (reads[w.id] ||= { last_id: 0, mentions: 0 }).unread = Math.min(w.n, 999);
  const fr = await D.all('SELECT other_id, state FROM friends WHERE user_id=?', me.id);
  const fu = await usersById(D, fr.map((f) => f.other_id));
  const friends = fr.map((f) => ({ user: brief(fu.get(f.other_id)), state: f.state }));
  const settings = {};
  for (const r of await D.all('SELECT k, v FROM settings WHERE user_id=?', me.id)) settings[r.k] = r.v;
  const muted = (await D.all('SELECT kind, target_id FROM muted WHERE user_id=?', me.id)).map((m) => m.kind + ':' + m.target_id);
  const sids = servers.map((s) => s.id);
  let voice = [];
  if (sids.length) {
    const vr = await D.all(`SELECT v.channel_id, v.server_id, v.user_id, v.muted, v.deaf FROM voice_states v WHERE v.server_id IN (${inList(sids.length)})`, ...sids);
    const vu = await usersById(D, vr.map((r) => r.user_id));
    voice = vr.map((r) => ({ channel_id: r.channel_id, server_id: r.server_id, user: brief(vu.get(r.user_id)), muted: !!r.muted, deaf: !!r.deaf }));
  }
  const worn = servers.find((s) => s.id === u.tag_server);
  return json({ voice, me: { ...u, avatar: u.avatar || null, tag: tagOut(worn) || null }, servers: out, dms, reads, friends, emojis, settings, muted, admin: isAdmin(x), mod: !isAdmin(x) && x.D.siteMod === x.me.id, mod_perms: isAdmin(x) ? SM_ALL : x.D.siteMod === x.me.id ? (x.D.modPerms == null ? SM_DEFAULT : x.D.modPerms) : 0, badges: await badgeMap(D, x.env) });
}
const isAdmin = (x) => (x.env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).includes(x.me.username.toLowerCase());

// ---------- accounts ----------
const FOUNDER_LIST = (env) => (env.FOUNDERS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isFounder = (env, username) => FOUNDER_LIST(env).includes(String(username || '').toLowerCase());
export const cleanEmail = (e) => { const v = String(e == null ? '' : e).trim().toLowerCase(); return v.length <= 120 && /^[^\s@<>()\[\]\\,;:"]+@[^\s@<>()\[\]\\,;:"]+\.[a-z]{2,}$/i.test(v) ? v : ''; };
// who can sign up without an email, so the sign-up form can say so
async function signupInfo() { return null; }
async function register(x) {
  const { D, req } = x;
  const b = await x.body();
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  await rate(D, 'reg:' + ip, 8, 3600);
  await refuseIfBanned(x);
  const username = String(b.username || '').trim();
  if (!USERNAME.test(username)) bad('Usernames are 2 to 32 letters, numbers, dots, dashes and underscores!');
  if (NO_NAMES.has(username.toLowerCase())) bad('That name is kept for Phosphor itself!');
  const pw = String(b.password || '');
  if (pw.length < 8 || pw.length > 200) bad('Passwords need at least 8 characters!');
  if (await D.first('SELECT 1 AS x FROM users WHERE username=?', username)) bad('That username is taken!', 409);
  const display = cleanName(b.display || username, 32) || username;
  // an email address is needed to sign up, except for the founders (the FOUNDERS list)
  const founder = isFounder(x.env, username);
  const email = cleanEmail(b.email);
  if (!email && !founder) bad('Type an email address to sign up!');
  if (b.email && String(b.email).trim() && !email) bad('That email address does not look right!');
  if (email && (await D.first('SELECT 1 AS x FROM users WHERE lower(email)=?', email))) bad('That email address already has an account!', 409);
  const row = await D.first('INSERT INTO users(username, display, pw, created, email, color, banner) VALUES(?,?,?,?,?,?,?) RETURNING id', username, display, await hashPw(pw), Date.now(), email, '#ffffff', '#ffffff');
  await recordMarks(x, row.id);
  const token = await newSession(D, row.id, req.headers.get('user-agent'));
  return await rememberOthers(x, json({ ok: true, id: row.id }, 200, { 'set-cookie': cookie(req, token, 30 * 86400) }), row.id);
}
// change or add your email address (your password confirms it); founders may also take it off
async function setEmail(x) {
  const { D, me, env } = x;
  await rate(D, 'email:' + me.id, 10, 3600);
  const b = await x.body();
  const row = await D.first('SELECT pw, username FROM users WHERE id=?', me.id);
  if (!row || !(await checkPw(String(b.password || ''), row.pw))) bad('That password does not match!', 401);
  const email = cleanEmail(b.email);
  if (!email) { if (String(b.email || '').trim()) bad('That email address does not look right!'); if (!isFounder(env, row.username)) bad('An email address is needed for your account!'); }
  if (email && (await D.first('SELECT 1 AS x FROM users WHERE lower(email)=? AND id!=?', email, me.id))) bad('That email address already has an account!', 409);
  await D.run('UPDATE users SET email=? WHERE id=?', email, me.id);
  return json({ ok: true, email });
}
async function login(x) {
  const { D, req } = x;
  const b = await x.body();
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  await rate(D, 'login:' + ip, 20, 600);
  await D.run('UPDATE users SET suspended=0, suspend_reason=\'\', suspend_until=0 WHERE suspended=1 AND banned=0 AND suspend_until>0 AND suspend_until<=?', Date.now());   // timed suspensions run out by themselves
  const u = await D.first('SELECT id, pw, suspended, suspend_reason, suspend_until FROM users WHERE username=?', String(b.username || '').trim());
  if (!u || !(await checkPw(String(b.password || ''), u.pw))) bad('That username and password do not match!', 401);
  if (u.suspended) bad('This account is suspended' + (u.suspend_reason ? ': ' + u.suspend_reason : '') + (u.suspend_until ? ' (until ' + new Date(u.suspend_until).toISOString().replace('T', ' ').slice(0, 16) + ' UTC)' : '') + '!', 403);
  await recordMarks(x, u.id);
  const token = await newSession(D, u.id, req.headers.get('user-agent'));
  return await rememberOthers(x, json({ ok: true, id: u.id }, 200, { 'set-cookie': cookie(req, token, 30 * 86400) }), u.id);
}
async function logout(x) {
  const { D, req, me } = x;
  await D.run('DELETE FROM sessions WHERE hash=?', await sha256(me.sid));
  return json({ ok: true }, 200, { 'set-cookie': cookie(req, '', 0) });
}
async function changePassword(x) {
  const { D, me } = x;
  const b = await x.body();
  const row = await D.first('SELECT pw FROM users WHERE id=?', me.id);
  if (!(await checkPw(String(b.old || ''), row.pw))) bad('Your old password is not right!', 403);
  const pw = String(b.password || '');
  if (pw.length < 8) bad('Passwords need at least 8 characters!');
  await D.run('UPDATE users SET pw=? WHERE id=?', await hashPw(pw), me.id);
  await D.run('DELETE FROM sessions WHERE user_id=? AND hash!=?', me.id, await sha256(me.sid));
  return json({ ok: true });
}
async function patchMe(x) {
  const { D, me, env } = x;
  const b = await x.body(1024 * 1024);
  const sets = [];
  const vals = [];
  if (b.display !== undefined) {
    sets.push('display=?');
    vals.push(cleanName(b.display, 32) || me.username);
  }
  if (b.bio !== undefined) {
    sets.push('bio=?');
    vals.push(clean(b.bio, 600));
  }
  if (b.status_text !== undefined) {
    const txt = clean(b.status_text, 200);
    sets.push('status_text=?');
    vals.push(txt);
    // a status lasts a short while (1 hour unless you pick another time); status_for is in minutes and 0 means it never runs out
    let mins = b.status_for === undefined || b.status_for === null ? 60 : Math.floor(Number(b.status_for));
    if (!Number.isFinite(mins) || mins < 0) mins = 60;
    mins = Math.min(mins, 365 * 1440);
    sets.push('status_until=?');
    vals.push(txt && mins > 0 ? Date.now() + mins * 60000 : 0);
  }
  if (b.color !== undefined) {
    if (!isColor(b.color)) bad('Pick a color like #ff9b3d!');
    sets.push('color=?');
    vals.push(b.color);
  }
  if (b.pronouns !== undefined) {
    sets.push('pronouns=?');
    vals.push(clean(b.pronouns, 24));
  }
  if (b.banner !== undefined) {
    if (b.banner && !isColor(b.banner)) bad('The banner color should look like #ff9b3d!');
    sets.push('banner=?');
    vals.push(b.banner || '');
  }
  if (b.avatar !== undefined) {
    const old = await D.first('SELECT avatar FROM users WHERE id=?', me.id);
    if (b.avatar === null || b.avatar === '') {
      sets.push('avatar=NULL');
      await dropAvatar(D, old.avatar);
    } else {
      const { bytes, mime } = imageFromDataUrl(b.avatar, 256 * 1024);
      const id = await saveBlob(D, { kind: 'avatar', mime, owner: me.id, bytes });
      sets.push('avatar=?');
      vals.push(id);
      await dropAvatar(D, old.avatar);
    }
  }
  if (sets.length) await D.run(`UPDATE users SET ${sets.join(', ')} WHERE id=?`, ...vals, me.id);
  const u = await D.first('SELECT u.id, u.username, u.display, u.color, u.bio, u.status_text, u.status_until, u.tag_server, u.avatar, u.banner, u.pronouns, s.tag, s.tag_icon, s.tag_color FROM users u LEFT JOIN servers s ON s.id=u.tag_server AND s.tag != \'\' WHERE u.id=?', me.id);
  await publish(env, await audienceOf(D, me.id), 'user_update', { user: { ...brief(u), bio: u.bio, status_text: u.status_text, banner: u.banner, pronouns: u.pronouns } });
  return json({ me: { ...u, tag: tagOut(u) || null } });
}
async function getUser(x, m) {
  const { D, me } = x;
  const id = Number(m[1]);
  const u = await D.first("SELECT u.id, u.username, u.display, u.color, u.bio, u.status_text, u.avatar, u.banner, u.pronouns, u.created, s.tag, s.tag_icon, s.tag_color FROM users u LEFT JOIN servers s ON s.id=u.tag_server AND s.tag!='' AND EXISTS (SELECT 1 FROM members m WHERE m.server_id=s.id AND m.user_id=u.id) WHERE u.id=?", id);
  if (!u) bad('Nobody has that id!', 404);
  const mutual = await D.all('SELECT s.id, s.name, s.icon FROM servers s JOIN members a ON a.server_id=s.id AND a.user_id=? JOIN members b ON b.server_id=s.id AND b.user_id=?', me.id, id);
  const fr = await D.first('SELECT state FROM friends WHERE user_id=? AND other_id=?', me.id, id);
  const note = await D.first('SELECT note FROM user_notes WHERE user_id=? AND target_id=?', me.id, id);
  return json({ user: { ...u, tag: tagOut(u) || null }, mutual, friend_state: fr ? fr.state : null, note: note ? note.note : '' });
}
async function setSettings(x) {
  const { D, me } = x;
  const b = await x.body();
  for (const [k, v] of Object.entries(b)) {
    if (!/^[a-z_]{1,32}$/.test(k)) continue;
    await D.run('INSERT INTO settings(user_id,k,v) VALUES(?,?,?) ON CONFLICT(user_id,k) DO UPDATE SET v=excluded.v', me.id, k, clean(typeof v === 'string' ? v : JSON.stringify(v), 2000));
  }
  return json({ ok: true });
}
async function setMute(x) {
  const { D, me } = x;
  const b = await x.body();
  if (!['server', 'channel'].includes(b.kind)) bad('Mute a server or a channel!');
  const id = Number(b.id);
  if (b.on) await D.run('INSERT OR IGNORE INTO muted(user_id,kind,target_id) VALUES(?,?,?)', me.id, b.kind, id);
  else await D.run('DELETE FROM muted WHERE user_id=? AND kind=? AND target_id=?', me.id, b.kind, id);
  return json({ ok: true });
}
async function presence(x) {
  const b = await x.body();
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Boolean).slice(0, 500);
  return json(await onlineOf(x.env, ids));
}

// ---------- servers ----------
async function createServer(x) {
  const { D, me, env } = x;
  const b = await x.body(1024 * 1024);
  await rate(D, 'srv:' + me.id, 10, 3600);
  const name = cleanName(b.name, 60);
  if (name.length < 2) bad('Give the server a name (at least 2 letters)!');
  const count = await D.first('SELECT COUNT(*) AS n FROM servers WHERE owner_id=?', me.id);
  if (count.n >= 20) bad('You can own up to 20 servers!');
  const now = Date.now();
  let icon = null;
  if (b.icon) {
    const { bytes, mime } = imageFromDataUrl(b.icon, 256 * 1024);
    icon = await saveBlob(D, { kind: 'icon', mime, owner: me.id, bytes });
  }
  const srv = await D.first('INSERT INTO servers(name, icon, owner_id, description, color, created) VALUES(?,?,?,?,?,?) RETURNING *', name, icon, me.id, clean(b.description, 200), isColor(b.color) ? b.color : '#ff9b3d', now);
  await D.run('INSERT INTO members(server_id,user_id,joined) VALUES(?,?,?)', srv.id, me.id, now);
  await D.run("INSERT INTO roles(server_id,name,color,perms,position,is_default) VALUES(?,?,?,?,?,1)", srv.id, 'everyone', '', DEFAULT_PERMS, 0);
  const g = await D.first("INSERT INTO channels(server_id,type,name,topic,category,position,created) VALUES(?,?,?,?,?,?,?) RETURNING *", srv.id, 'text', 'general', 'Say hello!', 'Text channels', 0, now);
  await D.run("INSERT INTO channels(server_id,type,name,topic,category,position,created) VALUES(?,?,?,?,?,?,?)", srv.id, 'announcement', 'announcements', 'News for everyone', 'Text channels', 1, now);
  await D.run('UPDATE servers SET system_channel=? WHERE id=?', g.id, srv.id);
  await audit(D, srv.id, me.id, 'server_create', name);
  void env;
  return json({ id: srv.id });
}
async function getServer(x, m) {
  const { D, me } = x;
  const id = Number(m[1]);
  const st = await standing(D, id, me.id);
  if (!st) bad('You are not in that server!', 403);
  const s = await D.first('SELECT * FROM servers WHERE id=?', id);
  const chans = (await D.all('SELECT * FROM channels WHERE server_id=? ORDER BY position, id', id)).filter((c) => channelVisible(c, st));
  const roles = await D.all('SELECT * FROM roles WHERE server_id=? ORDER BY position DESC, id', id);
  const emojis = await D.all('SELECT id, server_id, name, blob_id, animated FROM emojis WHERE server_id=? ORDER BY name', id);
  return json({ ...serverOut(s), channels: chans.map(channelOut), roles: roles.map(roleOut), emojis, my: { nick: st.nick, perms: st.perms, role_ids: st.roleIds, owner: st.owner, timeout: st.timeout } });
}
async function patchServer(x, m) {
  const { D, me, env } = x;
  const id = Number(m[1]);
  const st = await standing(D, id, me.id);
  need(st, P.MANAGE_SERVER, 'Only people who can manage the server can change it!');
  const b = await x.body(1024 * 1024);
  const sets = [];
  const vals = [];
  if (b.name !== undefined) {
    const n = cleanName(b.name, 60);
    if (n.length < 2) bad('The name needs at least 2 letters!');
    sets.push('name=?');
    vals.push(n);
  }
  if (b.description !== undefined) {
    sets.push('description=?');
    vals.push(clean(b.description, 200));
  }
  if (b.color !== undefined) {
    if (!isColor(b.color)) bad('Pick a color like #ff9b3d!');
    sets.push('color=?');
    vals.push(b.color);
  }
  if (b.discoverable !== undefined) {
    if (b.discoverable && (await D.first('SELECT admin_hidden FROM servers WHERE id=?', id)).admin_hidden) bad('The Phosphor team hid this server from Discover, so it cannot be listed!', 403);
    sets.push('discoverable=?');
    vals.push(b.discoverable ? 1 : 0);
  }
  if (b.tags !== undefined) {
    sets.push('tags=?');
    vals.push(clean(String(b.tags).toLowerCase().replace(/[^a-z0-9, -]/g, ''), 80));
  }
  if (b.system_channel !== undefined) {
    const c = await D.first('SELECT id FROM channels WHERE id=? AND server_id=?', Number(b.system_channel), id);
    sets.push('system_channel=?');
    vals.push(c ? c.id : null);
  }
  if (b.icon !== undefined) {
    const old = await D.first('SELECT icon FROM servers WHERE id=?', id);
    if (!b.icon) {
      sets.push('icon=NULL');
      await dropBlob(D, old.icon);
    } else {
      const { bytes, mime } = imageFromDataUrl(b.icon, 256 * 1024);
      const bid = await saveBlob(D, { kind: 'icon', mime, owner: me.id, bytes });
      sets.push('icon=?');
      vals.push(bid);
      await dropBlob(D, old.icon);
    }
  }
  if (b.banner !== undefined) {
    const old = await D.first('SELECT banner FROM servers WHERE id=?', id);
    if (!b.banner) {
      sets.push('banner=NULL');
      await dropBlob(D, old.banner);
    } else {
      const { bytes, mime } = imageFromDataUrl(b.banner, 700 * 1024);
      const bid = await saveBlob(D, { kind: 'banner', mime, owner: me.id, bytes });
      sets.push('banner=?');
      vals.push(bid);
      await dropBlob(D, old.banner);
    }
  }
  if (b.owner_id !== undefined) {
    if (!st.owner) bad('Only the owner can give the server to someone else!', 403);
    const target = Number(b.owner_id);
    if (!(await D.first('SELECT 1 AS x FROM members WHERE server_id=? AND user_id=?', id, target))) bad('That person is not in the server!');
    sets.push('owner_id=?');
    vals.push(target);
    await audit(D, id, me.id, 'owner_transfer', String(target));
  }
  if (sets.length) await D.run(`UPDATE servers SET ${sets.join(', ')} WHERE id=?`, ...vals, id);
  await audit(D, id, me.id, 'server_update', Object.keys(b).join(','));
  const s = await D.first('SELECT * FROM servers WHERE id=?', id);
  await publish(env, await serverMembers(D, id), 'server_update', { server: serverOut(s) });
  return json({ server: serverOut(s) });
}
async function deleteServer(x, m) {
  const { D, me, env } = x;
  const id = Number(m[1]);
  const s = await D.first('SELECT * FROM servers WHERE id=?', id);
  if (!s) bad('No such server!', 404);
  if (s.owner_id !== me.id && !smCan(D, SM.DELETE_SERVERS)) bad('Only the owner can delete a server!', 403);
  if (s.owner_id !== me.id) await (await import('./api7.js')).adminNote(D, me.id, 'delete_server', s.name, 'owner ' + s.owner_id);
  await purgeServer(D, env, s);
  return json({ ok: true });
}
// take a server and everything in it out of the database (also used when an owner deletes their account)
export async function purgeServer(D, env, s) {
  const id = s.id;
  const members = await serverMembers(D, id);
  const chans = (await D.all('SELECT id FROM channels WHERE server_id=?', id)).map((c) => c.id);
  const stmts = [];
  for (const c of chans) {
    stmts.push(D.stmt('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', c));
    stmts.push(D.stmt('DELETE FROM msg_files WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', c));
    stmts.push(D.stmt('DELETE FROM messages WHERE channel_id=?', c));
    stmts.push(D.stmt('DELETE FROM reads WHERE channel_id=?', c));
  }
  stmts.push(D.stmt('DELETE FROM pick_a WHERE q_id IN (SELECT id FROM pick_q WHERE server_id=?)', id), D.stmt('DELETE FROM pick_q WHERE server_id=?', id), D.stmt('DELETE FROM pick_cfg WHERE server_id=?', id));
  for (const t of ['channels', 'members', 'roles', 'member_roles', 'emojis', 'invites', 'bans', 'audit', 'voice_states', 'webhooks']) stmts.push(D.stmt(`DELETE FROM ${t} WHERE server_id=?`, id));
  stmts.push(D.stmt('UPDATE users SET tag_server=NULL WHERE tag_server=?', id));
  stmts.push(D.stmt('DELETE FROM servers WHERE id=?', id));
  await D.batch(stmts);
  await dropBlob(D, s.icon);
  await publish(env, members, 'server_delete', { server_id: id });
}
async function leaveServer(x, m) {
  const { D, me, env } = x;
  const id = Number(m[1]);
  const s = await D.first('SELECT owner_id FROM servers WHERE id=?', id);
  if (!s) bad('No such server!', 404);
  if (s.owner_id === me.id) bad('Give the server to someone else first, or delete it!', 400);
  await D.run('DELETE FROM voice_states WHERE user_id=? AND server_id=?', me.id, id);
  await D.batch([D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', id, me.id), D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=?', id, me.id)]);
  await sys(x, id, `${me.display || me.username} left the server.`);
  await publish(env, [me.id], 'server_delete', { server_id: id });
  await publish(env, await serverMembers(D, id), 'member_remove', { server_id: id, user_id: me.id });
  return json({ ok: true });
}
// a small notice in the server's system channel
export async function sys(x, serverId, text) {
  const { D, env } = x;
  const s = await D.first('SELECT system_channel FROM servers WHERE id=?', serverId);
  if (!s || !s.system_channel) return;
  const ch = await D.first('SELECT * FROM channels WHERE id=?', s.system_channel);
  if (!ch) return;
  const row = await D.first("INSERT INTO messages(channel_id, author_id, content, created, kind) VALUES(?,?,?,?, 'system') RETURNING *", ch.id, 0, text, Date.now());
  await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, ch.id);
  const [msg] = await hydrate(D, [row], 0);
  await publish(env, await viewers(D, ch), 'message_create', { message: msg, channel_id: ch.id, server_id: serverId });
}
async function listMembers(x, m) {
  const { D, me } = x;
  const id = Number(m[1]);
  const st = await standing(D, id, me.id);
  if (!st) bad('You are not in that server!', 403);
  const rows = await D.all('SELECT m.user_id, m.nick, m.joined, m.timeout_until, u.username, u.display, u.color, u.avatar, u.status_text, u.status_until, u.bot, ts.tag AS tag, ts.tag_icon AS tag_icon, ts.tag_color AS tag_color FROM members m JOIN users u ON u.id=m.user_id LEFT JOIN servers ts ON ts.id=u.tag_server AND ts.tag != \'\' AND EXISTS (SELECT 1 FROM members m2 WHERE m2.server_id=ts.id AND m2.user_id=u.id) WHERE m.server_id=? ORDER BY lower(u.username) LIMIT 1000', id);
  const roles = await D.all('SELECT user_id, role_id FROM member_roles WHERE server_id=?', id);
  const byUser = new Map();
  for (const r of roles) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, []);
    byUser.get(r.user_id).push(r.role_id);
  }
  const online = await onlineOf(x.env, rows.map((r) => r.user_id));
  return json({
    members: rows.map((r) => ({ id: r.user_id, username: r.username, display: r.display || r.username, color: r.color, avatar: r.avatar || null, nick: r.nick, joined: r.joined, timeout: r.timeout_until, status_text: r.status_text, status_until: r.status_until || 0, tag: tagOut(r), bot: !!r.bot, role_ids: byUser.get(r.user_id) || [], status: online[r.user_id] || 'offline' })),
  });
}

// ---------- channels ----------
function parseRoles(v) {
  if (v === undefined) return undefined;
  if (v === null || (Array.isArray(v) && !v.length)) return null;
  if (!Array.isArray(v)) bad('Roles should be a list!');
  return JSON.stringify(v.map(Number).filter(Boolean).slice(0, 50));
}
// who can see a private channel: the roles and the people picked by name. Nothing picked at all means everyone (a public channel)
function visibilityOf(b, cur) {
  if (b.roles === undefined && b.users === undefined) return undefined;
  const ids = (v, n) => (Array.isArray(v) ? [...new Set(v.map(Number).filter(Boolean))].slice(0, n) : []);
  const roles = b.roles === undefined ? (cur && cur.roles ? JSON.parse(cur.roles) : []) : ids(b.roles, 50);
  const users = b.users === undefined ? (cur && cur.users ? JSON.parse(cur.users) : []) : ids(b.users, 100);
  if (b.private === false || (!roles.length && !users.length && b.private !== true)) return { roles: null, users: null };
  return { roles: JSON.stringify(roles), users: JSON.stringify(users) };
}
async function createChannel(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const name = cleanName(b.name, 60).toLowerCase().replace(/[^a-z0-9À-￿ _-]/g, '').replace(/\s+/g, '-');
  if (!name) bad('Give the channel a name!');
  const type = ['announcement', 'voice', 'forum', 'gallery', 'whiteboard'].includes(b.type) ? b.type : 'text';
  const vis = visibilityOf(b, null);
  const n = await D.first("SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS p FROM channels WHERE server_id=? AND type!='thread'", sid);
  if (n.n >= 100) bad('A server can have up to 100 channels!');
  const ch = await D.first('INSERT INTO channels(server_id,type,name,topic,category,position,slowmode,roles,users,created,icon) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING *', sid, type, name, clean(b.topic, 200), cleanName(b.category || 'Text channels', 40), n.p + 1, Math.max(0, Math.min(21600, Number(b.slowmode) || 0)), (vis ? vis.roles : null), (vis ? vis.users : null), Date.now(), cleanIcon(b.icon));
  if (type === 'whiteboard' && ['small', 'medium', 'large'].includes(b.board_size)) { await D.run('UPDATE channels SET board_size=? WHERE id=?', b.board_size, ch.id); ch.board_size = b.board_size; }
  await audit(D, sid, me.id, 'channel_create', name);
  await publish(env, await viewers(D, ch), 'channel_create', { channel: channelOut(ch) });
  return json({ channel: channelOut(ch) });
}
// a channel icon: '' (the default for its type), v:name (a Vadivam icon) or a single emoji
const cleanIcon = (v) => { const s = String(v == null ? '' : v).trim(); if (/^v:[a-z0-9_-]{1,40}$/.test(s)) return s; if (/^[^\w\s<>&"'`]{1,16}$/u.test(s) && !/^[\x00-\x7f]+$/.test(s)) return s.slice(0, 16); return ''; };
async function patchChannel(x, m) {
  const { D, me, env } = x;
  const id = Number(m[1]);
  const ch = await D.first('SELECT * FROM channels WHERE id=? AND server_id IS NOT NULL', id);
  if (!ch) bad('No such channel!', 404);
  const st = await standing(D, ch.server_id, me.id);
  need(st, P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  const b = await x.body();
  const before = await viewers(D, ch);
  const sets = [];
  const vals = [];
  if (b.name !== undefined) {
    const name = cleanName(b.name, 60).toLowerCase().replace(/[^a-z0-9À-￿ _-]/g, '').replace(/\s+/g, '-');
    if (!name) bad('Give the channel a name!');
    sets.push('name=?');
    vals.push(name);
  }
  if (b.icon !== undefined) {
    sets.push('icon=?');
    vals.push(cleanIcon(b.icon));
  }
  if (b.topic !== undefined) {
    sets.push('topic=?');
    vals.push(clean(b.topic, 200));
  }
  if (b.category !== undefined) {
    sets.push('category=?');
    vals.push(cleanName(b.category, 40));
  }
  if (b.position !== undefined) {
    sets.push('position=?');
    vals.push(Math.max(0, Math.min(999, Number(b.position) || 0)));
  }
  if (b.slowmode !== undefined) {
    sets.push('slowmode=?');
    vals.push(Math.max(0, Math.min(21600, Number(b.slowmode) || 0)));
  }
  if (b.type !== undefined && ['text', 'announcement'].includes(b.type) && ['text', 'announcement'].includes(ch.type)) {
    sets.push('type=?');
    vals.push(b.type);
  }
  const vis = visibilityOf(b, ch);
  if (vis) {
    sets.push('roles=?', 'users=?');
    vals.push(vis.roles, vis.users);
  }
  if (b.board_size !== undefined && ch.type === 'whiteboard' && ['small', 'medium', 'large'].includes(b.board_size)) {
    sets.push('board_size=?');
    vals.push(b.board_size);
    // a smaller board: bring items that would fall outside back inside
    const W = { small: [2400, 1500], medium: [4000, 2500], large: [6400, 4000] }[b.board_size];
    await D.run('UPDATE stickies SET x=MIN(x,?), y=MIN(y,?) WHERE channel_id=?', W[0] - 140, W[1] - 140, id);
  }
  if (sets.length) await D.run(`UPDATE channels SET ${sets.join(', ')} WHERE id=?`, ...vals, id);
  const c2 = await D.first('SELECT * FROM channels WHERE id=?', id);
  await audit(D, ch.server_id, me.id, 'channel_update', c2.name);
  const after = await viewers(D, c2);
  await publish(env, after, 'channel_update', { channel: channelOut(c2) });
  const lost = before.filter((u) => !after.includes(u));
  await publish(env, lost, 'channel_delete', { channel_id: id, server_id: ch.server_id });
  return json({ channel: channelOut(c2) });
}
async function deleteChannel(x, m) {
  const { D, me, env } = x;
  const id = Number(m[1]);
  const ch = await D.first('SELECT * FROM channels WHERE id=? AND server_id IS NOT NULL', id);
  if (!ch) bad('No such channel!', 404);
  const st = await standing(D, ch.server_id, me.id);
  if (!(ch.type === 'thread' && ch.owner_id === me.id)) need(st, P.MANAGE_CHANNELS, 'You need to be able to manage channels!');
  if (ch.type !== 'thread' && (await D.first("SELECT COUNT(*) AS n FROM channels WHERE server_id=? AND type!='thread'", ch.server_id)).n <= 1) bad('A server needs at least one channel!');
  const who = await viewers(D, ch);
  for (const t of await D.all("SELECT id FROM channels WHERE parent_id=?", id)) await D.batch([D.stmt('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', t.id), D.stmt('DELETE FROM msg_files WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', t.id), D.stmt('DELETE FROM messages WHERE channel_id=?', t.id), D.stmt('DELETE FROM channels WHERE id=?', t.id)]);
  await D.run("DELETE FROM perm_overwrites WHERE server_id=? AND scope='channel' AND ref=?", ch.server_id, String(id));
  await D.batch([
    D.stmt('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', id),
    D.stmt('DELETE FROM msg_files WHERE message_id IN (SELECT id FROM messages WHERE channel_id=?)', id),
    D.stmt('DELETE FROM messages WHERE channel_id=?', id),
    D.stmt('DELETE FROM reads WHERE channel_id=?', id),
    D.stmt('DELETE FROM board_strokes WHERE channel_id=?', id),
    D.stmt('DELETE FROM post_tag_links WHERE thread_id=? OR tag_id IN (SELECT id FROM post_tags WHERE channel_id=?)', id, id), D.stmt('DELETE FROM post_tags WHERE channel_id=?', id), D.stmt('DELETE FROM post_tag_cfg WHERE channel_id=?', id),
    D.stmt('DELETE FROM channels WHERE id=?', id),
    D.stmt('UPDATE servers SET system_channel=NULL WHERE system_channel=?', id),
  ]);
  await audit(D, ch.server_id, me.id, 'channel_delete', ch.name);
  await publish(env, who, 'channel_delete', { channel_id: id, server_id: ch.server_id });
  return json({ ok: true });
}

// ---------- messages ----------
async function listMessages(x, m) {
  const { D, me, url } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 50));
  const before = Number(url.searchParams.get('before')) || 0;
  const after = Number(url.searchParams.get('after')) || 0;
  let rows;
  if (after) rows = await D.all('SELECT * FROM messages WHERE channel_id=? AND id>? ORDER BY id ASC LIMIT ?', ch.id, after, limit);
  else if (before) rows = (await D.all('SELECT * FROM messages WHERE channel_id=? AND id<? ORDER BY id DESC LIMIT ?', ch.id, before, limit)).reverse();
  else rows = (await D.all('SELECT * FROM messages WHERE channel_id=? ORDER BY id DESC LIMIT ?', ch.id, limit)).reverse();
  return json({ messages: await hydrate(D, rows, me.id), has_more: rows.length === limit });
}
async function sendMessage(x, m) {
  const { D, me, env } = x;
  const { ch, st, dm } = await channelFor(D, me.id, Number(m[1]));
  const b = await x.body();
  // a site admin can speak as someone else (it is written in the admin log, and the message belongs to that person)
  let author = me;
  if (b.as_user) {
    if (!smCan(D, SM.SPEAK_AS)) bad('You need the site mod power "Send as other people" for that!', 403);
    const t = await D.first('SELECT id, username FROM users WHERE id=? OR lower(username)=lower(?)', Number(b.as_user) || 0, String(b.as_user).replace(/^@/, ''));
    if (!t) bad('There is no person with that name!', 404);
    author = t;
  }
  if (ch.type === 'voice') bad('Voice channels are for talking, not typing!');
  if (['forum', 'gallery', 'whiteboard'].includes(ch.type)) bad('Write in a post instead: this kind of channel has no chat of its own!');
  await rate(D, 'msg:' + me.id, 12, 10);
  if (!dm) {
    need(st, P.SEND, 'You cannot send messages in this server!');
    if (ch.type === 'announcement' && !can(st, P.MANAGE_MESSAGES)) bad('Only moderators can post in announcement channels!', 403);
    if (ch.locked && !can(st, P.MANAGE_MESSAGES)) bad('This channel is locked right now: only moderators can write in it!', 403);
    if (st.timeout > Date.now()) bad('You are in a time-out right now!', 403);
    if (ch.slowmode && !can(st, P.MANAGE_MESSAGES)) {
      const last = await D.first('SELECT created FROM messages WHERE channel_id=? AND author_id=? ORDER BY id DESC LIMIT 1', ch.id, me.id);
      if (last && Date.now() - last.created < ch.slowmode * 1000) bad('Slow mode is on: wait a little before the next message!', 429);
    }
  } else {
    await dmBlockCheck(D, me.id, ch.id);
  }
  const content = clean(b.content, 20000).trim();
  if (!dm && ch.server_id) await automodCheck(D, ch, st, me, content);
  const fileIds = (Array.isArray(b.files) ? b.files : []).map(Number).filter(Boolean).slice(0, 6);
  if (!content && !fileIds.length) bad('Write something first!');
  if (fileIds.length && !dm) need(st, P.ATTACH, 'You cannot attach files here!');
  let replyTo = null;
  if (b.reply_to) {
    const r = await D.first('SELECT id FROM messages WHERE id=? AND channel_id=?', Number(b.reply_to), ch.id);
    if (r) replyTo = r.id;
  }
  const files = [];
  for (const id of fileIds) {
    const f = await D.first("SELECT id, mime, name, size FROM blobs WHERE id=? AND owner=? AND kind='file' AND ready=1", id, me.id);
    if (!f) bad('One of the files is not yours or is gone!');
    if (await D.first('SELECT 1 AS x FROM msg_files WHERE blob_id=?', id)) bad('That file was already sent!');
    files.push(f);
  }
  const mentions = await mentionsOf(D, content, ch, st);
  const row = await D.first('INSERT INTO messages(channel_id, author_id, content, reply_to, created, mentions, splash) VALUES(?,?,?,?,?,?,?) RETURNING *', ch.id, author.id, content, replyTo, Date.now(), JSON.stringify(mentions), cleanSplash(dm || can(st, P.SPLASH) ? b.splash : ''));
  for (const f of files) await D.run('INSERT INTO msg_files(message_id,blob_id,name,mime,size) VALUES(?,?,?,?,?)', row.id, f.id, f.name, f.mime, f.size);
  await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, ch.id);
  if (author.id !== me.id) await (await import('./api7.js')).adminNote(D, me.id, 'message_as', author.username, (ch.name || 'a direct message') + ' #' + row.id);
  const who = await viewers(D, ch);
  // the sender has read up to here; the people named get a mention badge
  await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) VALUES(?,?,?,0) ON CONFLICT(user_id,channel_id) DO UPDATE SET last_id=excluded.last_id, mentions=0', me.id, ch.id, row.id);
  const targets = await mentionTargets(D, ch, mentions, who);
  if (replyTo) {
    const rp = await D.first('SELECT author_id FROM messages WHERE id=?', replyTo);
    if (rp && who.includes(rp.author_id)) targets.add(rp.author_id);
  }
  targets.delete(me.id);
  for (const t of targets) await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) VALUES(?,?,0,1) ON CONFLICT(user_id,channel_id) DO UPDATE SET mentions=mentions+1', t, ch.id);
  const [msg] = await hydrate(D, [row], me.id);
  await publish(env, who, 'message_create', { message: msg, channel_id: ch.id, server_id: ch.server_id, mention_targets: [...targets] });
  // apps installed in the server get to see the message (never a message from an app, so apps cannot set each other off)
  if (ch.server_id && !author.bot && x.ctx) x.ctx.waitUntil(runBotsFor(env, D, { type: 'message', server_id: ch.server_id, channel_id: ch.id, message_id: row.id, fields: { id: row.id, content, author: author.username, author_name: author.display || author.username, author_id: author.id, channel: ch.name, channel_id: ch.id, mentions: (content.match(/@([A-Za-z0-9_.-]{2,32})/g) || []).map((s) => s.slice(1)) } }));
  return json({ message: msg });
}
// AutoMod: stops text with a blocked word, unless the person has the "Bypass AutoMod" power (or owns the server)
export async function automodCheck(D, ch, st, me, text) {
  if (!ch.server_id || bypassesAutomod(st)) return;
  const am = await D.first('SELECT automod FROM servers WHERE id=?', ch.server_id);
  const hit = am && am.automod ? automodHit(am.automod, text) : null;
  if (hit) {
    await audit(D, ch.server_id, me.id, 'automod_block', hit);
    bad('AutoMod blocked your message: it has a word this server does not allow!', 403);
  }
}
async function dmBlockCheck(D, meId, channelId) {
  const others = (await D.all('SELECT user_id AS id FROM dm_members WHERE channel_id=? AND user_id!=?', channelId, meId)).map((r) => r.id);
  if (others.length === 1) {
    const b = await D.first("SELECT 1 AS x FROM friends WHERE ((user_id=? AND other_id=?) OR (user_id=? AND other_id=?)) AND state='blocked'", others[0], meId, meId, others[0]);
    if (b) bad('You cannot message this person!', 403);
  }
}
async function editMessage(x, m) {
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg || msg.kind !== 'msg') bad('No such message!', 404);
  const { ch, st } = await channelFor(D, me.id, msg.channel_id);
  if (msg.author_id !== me.id && !smCan(D, SM.EDIT_MESSAGES)) bad('You can only edit your own messages!', 403);
  const b = await x.body();
  const content = clean(b.content, 20000).trim();
  if (!content) bad('A message cannot be empty (delete it instead)!');
  if (ch.server_id) await automodCheck(D, ch, st, me, content);
  const mentions = await mentionsOf(D, content, ch, st);
  await D.run('UPDATE messages SET content=?, edited=?, mentions=? WHERE id=?', content, Date.now(), JSON.stringify(mentions), msg.id);
  if (msg.author_id !== me.id) await (await import('./api7.js')).adminNote(D, me.id, 'edit_message', 'message ' + msg.id, 'by ' + msg.author_id);
  const row = await D.first('SELECT * FROM messages WHERE id=?', msg.id);
  const [out] = await hydrate(D, [row], me.id);
  await publish(env, await viewers(D, ch), 'message_update', { message: out, channel_id: ch.id });
  return json({ message: out });
}
async function deleteMessage(x, m) {
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg) bad('No such message!', 404);
  const { ch, st } = await channelFor(D, me.id, msg.channel_id);
  if (msg.author_id !== me.id && !(st && can(st, P.MANAGE_MESSAGES))) bad('You cannot delete that message!', 403);
  await D.batch([D.stmt('DELETE FROM reactions WHERE message_id=?', msg.id), D.stmt('DELETE FROM msg_files WHERE message_id=?', msg.id), D.stmt('DELETE FROM messages WHERE id=?', msg.id)]);
  if (msg.author_id !== me.id && ch.server_id) await audit(D, ch.server_id, me.id, 'message_delete', ch.name, 'by ' + msg.author_id);
  await publish(env, await viewers(D, ch), 'message_delete', { message_id: msg.id, channel_id: ch.id });
  return json({ ok: true });
}
async function pinMessage(x, m) {
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg) bad('No such message!', 404);
  const { ch, st, dm } = await channelFor(D, me.id, msg.channel_id);
  if (!dm) need(st, P.MANAGE_MESSAGES, 'Only moderators can pin messages!');
  const on = x.req.method === 'PUT';
  if (on && (await D.first('SELECT COUNT(*) AS n FROM messages WHERE channel_id=? AND pinned=1', ch.id)).n >= 50) bad('A channel can have up to 50 pins!');
  await D.run('UPDATE messages SET pinned=? WHERE id=?', on ? 1 : 0, msg.id);
  const row = await D.first('SELECT * FROM messages WHERE id=?', msg.id);
  const [out] = await hydrate(D, [row], me.id);
  await publish(env, await viewers(D, ch), 'message_update', { message: out, channel_id: ch.id });
  return json({ message: out });
}
async function listPins(x, m) {
  const { D, me } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  const rows = await D.all('SELECT * FROM messages WHERE channel_id=? AND pinned=1 ORDER BY id DESC', ch.id);
  return json({ messages: await hydrate(D, rows, me.id) });
}
async function react(x, m) {
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg) bad('No such message!', 404);
  const { ch, st, dm } = await channelFor(D, me.id, msg.channel_id);
  const emoji = decodeURIComponent(m[2]);
  if (!emoji || emoji.length > 40) bad('That emoji does not work!');
  const custom = /^c:(\d+)$/.exec(emoji);
  if (custom) {
    const e = await D.first('SELECT e.id FROM emojis e JOIN members mm ON mm.server_id=e.server_id AND mm.user_id=? WHERE e.id=?', me.id, Number(custom[1]));
    if (!e) bad('You cannot use that emoji!', 403);
  } else if (/[<>"'&]/.test(emoji)) bad('That emoji does not work!');
  const on = x.req.method === 'PUT';
  if (on) {
    if (!dm) need(st, P.REACT, 'You cannot react here!');
    if (!dm && st.timeout > Date.now()) bad('You are in a time-out right now!', 403);
    const n = await D.first('SELECT COUNT(DISTINCT emoji) AS n FROM reactions WHERE message_id=?', msg.id);
    if (n.n >= 20 && !(await D.first('SELECT 1 AS x FROM reactions WHERE message_id=? AND emoji=?', msg.id, emoji))) bad('A message can have up to 20 different reactions!');
    await D.run('INSERT OR IGNORE INTO reactions(message_id,user_id,emoji) VALUES(?,?,?)', msg.id, me.id, emoji);
  } else await D.run('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?', msg.id, me.id, emoji);
  const c = await D.first('SELECT COUNT(*) AS n FROM reactions WHERE message_id=? AND emoji=?', msg.id, emoji);
  await publish(env, await viewers(D, ch), on ? 'reaction_add' : 'reaction_remove', { message_id: msg.id, channel_id: ch.id, emoji, user_id: me.id, user: brief(me), count: c.n });
  if (on && ch.server_id && !me.bot && x.ctx) x.ctx.waitUntil(runBotsFor(env, D, { type: 'reaction', server_id: ch.server_id, channel_id: ch.id, message_id: msg.id, fields: { emoji, message_id: msg.id, message: msg.content, user: me.username, user_id: me.id } }));
  return json({ ok: true, count: c.n });
}
async function reactors(x, m) {
  const { D, me } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg) bad('No such message!', 404);
  await channelFor(D, me.id, msg.channel_id);
  const emoji = decodeURIComponent(m[2]);
  const rows = await D.all('SELECT user_id FROM reactions WHERE message_id=? AND emoji=? LIMIT 100', msg.id, emoji);
  const us = await usersById(D, rows.map((r) => r.user_id));
  return json({ users: rows.map((r) => brief(us.get(r.user_id))) });
}
async function typing(x, m) {
  const { D, me, env } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  await rate(D, 'typ:' + me.id, 8, 10);
  const who = (await viewers(D, ch)).filter((u) => u !== me.id);
  await publish(env, who, 'typing', { channel_id: ch.id, user_id: me.id, name: me.display || me.username, at: Date.now() });
  return json({ ok: true });
}
async function ack(x, m) {
  const { D, me } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  const b = await x.body();
  const upto = Number(b.message_id) || ch.last_message;
  await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) VALUES(?,?,?,0) ON CONFLICT(user_id,channel_id) DO UPDATE SET last_id=MAX(last_id, excluded.last_id), mentions=0', me.id, ch.id, upto);
  return json({ ok: true });
}
async function search(x, m) {
  const { D, me, url } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  if (!st) bad('You are not in that server!', 403);
  const q = clean(url.searchParams.get('q') || '', 100).trim();
  if (q.length < 2) bad('Type at least 2 letters to search!');
  await rate(D, 'search:' + me.id, 30, 60);
  const chans = (await D.all('SELECT * FROM channels WHERE server_id=?', sid)).filter((c) => channelVisible(c, st));
  if (!chans.length) return json({ messages: [] });
  const only = Number(url.searchParams.get('channel')) || 0;
  const from = Number(url.searchParams.get('from')) || 0;
  const ids = chans.map((c) => c.id).filter((id) => !only || id === only);
  const like = '%' + q.replace(/[%_\\]/g, (c) => '\\' + c) + '%';
  const rows = await D.all(`SELECT * FROM messages WHERE channel_id IN (${inList(ids.length)}) AND kind='msg' AND content LIKE ? ESCAPE '\\' ${from ? 'AND author_id=?' : ''} ORDER BY id DESC LIMIT 30`, ...ids, like, ...(from ? [from] : []));
  return json({ messages: await hydrate(D, rows, me.id) });
}

// AutoMod: the server's blocked words (stored as JSON {on, words}); a word matches inside other text too unless it is written with spaces around it in the list
export function automodHit(text, content) {
  let am;
  try {
    am = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!am || !am.on || !Array.isArray(am.words)) return null;
  const flat = String(content).toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[@4]/g, 'a').replace(/[3]/g, 'e').replace(/[10|!]/g, (c) => (c === '0' ? 'o' : 'i')).replace(/\$/g, 's');
  for (const w of am.words) {
    const word = String(w).toLowerCase().trim();
    if (word && (content.toLowerCase().includes(word) || flat.includes(word))) return word;
  }
  return null;
}
export const routes = [
  ['POST', /^\/api\/register$/, register, { public: true }],
  ['GET', /^\/api\/signup-info$/, (x) => json({ founders: FOUNDER_LIST(x.env) }), { public: true }],
  ['PUT', /^\/api\/me\/email$/, setEmail],
  ['POST', /^\/api\/login$/, login, { public: true }],
  ['POST', /^\/api\/logout$/, logout],
  ['POST', /^\/api\/password$/, changePassword],
  ['GET', /^\/api\/bootstrap$/, bootstrap],
  ['PATCH', /^\/api\/me$/, patchMe],
  ['GET', /^\/api\/users\/(\d+)$/, getUser],
  ['PUT', /^\/api\/settings$/, setSettings],
  ['PUT', /^\/api\/mute$/, setMute],
  ['POST', /^\/api\/presence$/, presence],
  ['POST', /^\/api\/servers$/, createServer],
  ['GET', /^\/api\/servers\/(\d+)$/, getServer],
  ['PATCH', /^\/api\/servers\/(\d+)$/, patchServer],
  ['DELETE', /^\/api\/servers\/(\d+)$/, deleteServer],
  ['POST', /^\/api\/servers\/(\d+)\/leave$/, leaveServer],
  ['GET', /^\/api\/servers\/(\d+)\/members$/, listMembers],
  ['GET', /^\/api\/servers\/(\d+)\/search$/, search],
  ['POST', /^\/api\/servers\/(\d+)\/channels$/, createChannel],
  ['PATCH', /^\/api\/channels\/(\d+)$/, patchChannel],
  ['DELETE', /^\/api\/channels\/(\d+)$/, deleteChannel],
  ['GET', /^\/api\/channels\/(\d+)\/messages$/, listMessages],
  ['POST', /^\/api\/channels\/(\d+)\/messages$/, sendMessage],
  ['GET', /^\/api\/channels\/(\d+)\/pins$/, listPins],
  ['POST', /^\/api\/channels\/(\d+)\/typing$/, typing],
  ['POST', /^\/api\/channels\/(\d+)\/ack$/, ack],
  ['PATCH', /^\/api\/messages\/(\d+)$/, editMessage],
  ['DELETE', /^\/api\/messages\/(\d+)$/, deleteMessage],
  ['PUT', /^\/api\/messages\/(\d+)\/pin$/, pinMessage],
  ['DELETE', /^\/api\/messages\/(\d+)\/pin$/, pinMessage],
  ['PUT', /^\/api\/messages\/(\d+)\/reactions\/([^/]+)$/, react],
  ['DELETE', /^\/api\/messages\/(\d+)\/reactions\/([^/]+)$/, react],
  ['GET', /^\/api\/messages\/(\d+)\/reactions\/([^/]+)$/, reactors],
];
export { readJson, ALL_PERMS, ic, sha256 };
