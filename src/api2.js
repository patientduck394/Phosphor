// Phosphor API, part 2: roles, members (kick, ban, nicknames, time-outs), invites, custom emojis, direct messages, friends, files, audit log.

import { runBotsFor } from './api20.js';
import { bad, json, clean, cleanName, isColor, cleanStyle, cleanIcon, EMOJI_NAME, rate, standing, need, can, P, ALL_PERMS, saveBlob, readBlob, dropBlob, imageFromDataUrl, isAnimated, sniffImage, hex } from './lib.js';
import { publish, brief, usersById, channelFor, viewers, serverMembers, channelOut, roleOut, audit, hydrate } from './core.js';
import { sys } from './api.js';
import { leaveVoice } from './api3.js';

// ---------- roles ----------
async function createRole(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_ROLES, 'You need to be able to manage roles!');
  const b = await x.body();
  const name = cleanName(b.name, 40);
  if (!name) bad('Give the role a name!');
  if ((await D.first('SELECT COUNT(*) AS n FROM roles WHERE server_id=?', sid)).n >= 50) bad('A server can have up to 50 roles!');
  const perms = (Number(b.perms) || 0) & ALL_PERMS;
  if (!st.owner && (perms & ~st.perms) !== 0) bad('You cannot give a role powers you do not have!', 403);
  const pos = Math.min(st.top - 1, 998);
  const row = await D.first('INSERT INTO roles(server_id,name,color,perms,position,hoist,mentionable) VALUES(?,?,?,?,?,?,?) RETURNING *', sid, name, isColor(b.color) ? b.color : '', perms, Math.max(1, st.owner ? Number(b.position) || 1 : pos), b.hoist ? 1 : 0, b.mentionable ? 1 : 0);
  await audit(D, sid, me.id, 'role_create', name);
  await publish(env, await serverMembers(D, sid), 'role_update', { role: roleOut(row) });
  return json({ role: roleOut(row) });
}
async function patchRole(x, m) {
  const { D, me, env } = x;
  const role = await D.first('SELECT * FROM roles WHERE id=?', Number(m[1]));
  if (!role) bad('No such role!', 404);
  const st = await standing(D, role.server_id, me.id);
  need(st, P.MANAGE_ROLES, 'You need to be able to manage roles!');
  if (!st.owner && role.position >= st.top) bad('That role is above yours!', 403);
  const b = await x.body();
  const sets = [];
  const vals = [];
  if (b.name !== undefined && !role.is_default) {
    const n = cleanName(b.name, 40);
    if (!n) bad('Give the role a name!');
    sets.push('name=?');
    vals.push(n);
  }
  if (b.color !== undefined) {
    sets.push('color=?');
    vals.push(isColor(b.color) ? b.color : '');
  }
  if (b.perms !== undefined) {
    const perms = (Number(b.perms) || 0) & ALL_PERMS;
    if (!st.owner && (perms & ~st.perms) !== 0) bad('You cannot give a role powers you do not have!', 403);
    sets.push('perms=?');
    vals.push(perms);
  }
  if (b.hoist !== undefined && !role.is_default) {
    sets.push('hoist=?');
    vals.push(b.hoist ? 1 : 0);
  }
  if (b.mentionable !== undefined && !role.is_default) {
    sets.push('mentionable=?');
    vals.push(b.mentionable ? 1 : 0);
  }
  if (b.style !== undefined) {
    sets.push('style=?');
    vals.push(cleanStyle(b.style));
  }
  if (!role.is_default && (b.icon_image !== undefined || b.icon !== undefined)) {
    // the icon is either a picture the person uploads (stored as "b:ID") or up to two emoji characters
    const oldPic = /^b:(\d+)$/.exec(role.icon || '');
    if (b.icon_image) {
      const { bytes, mime } = imageFromDataUrl(b.icon_image, 64 * 1024);
      const id = await saveBlob(D, { kind: 'roleicon', mime, owner: me.id, bytes });
      sets.push('icon=?');
      vals.push('b:' + id);
      if (oldPic) await dropBlob(D, Number(oldPic[1]));
    } else if (b.icon_image === '' || (b.icon !== undefined && !(oldPic && b.icon === role.icon))) {
      // cleared, or switched to an emoji
      sets.push('icon=?');
      vals.push(b.icon_image === '' ? '' : cleanIcon(b.icon));
      if (oldPic) await dropBlob(D, Number(oldPic[1]));
    }
  }
  if (b.position !== undefined && !role.is_default) {
    const p = Math.max(1, Math.min(st.owner ? 998 : st.top - 1, Number(b.position) || 1));
    sets.push('position=?');
    vals.push(p);
  }
  if (sets.length) await D.run(`UPDATE roles SET ${sets.join(', ')} WHERE id=?`, ...vals, role.id);
  const row = await D.first('SELECT * FROM roles WHERE id=?', role.id);
  await audit(D, role.server_id, me.id, 'role_update', row.name);
  await publish(env, await serverMembers(D, role.server_id), 'role_update', { role: roleOut(row) });
  return json({ role: roleOut(row) });
}
async function deleteRole(x, m) {
  const { D, me, env } = x;
  const role = await D.first('SELECT * FROM roles WHERE id=?', Number(m[1]));
  if (!role) bad('No such role!', 404);
  if (role.is_default) bad('The everyone role cannot be deleted!');
  const st = await standing(D, role.server_id, me.id);
  need(st, P.MANAGE_ROLES, 'You need to be able to manage roles!');
  if (!st.owner && role.position >= st.top) bad('That role is above yours!', 403);
  await D.batch([D.stmt('DELETE FROM member_roles WHERE role_id=?', role.id), D.stmt('DELETE FROM roles WHERE id=?', role.id)]);
  const pic = /^b:(\d+)$/.exec(role.icon || '');
  if (pic) await dropBlob(D, Number(pic[1]));
  await audit(D, role.server_id, me.id, 'role_delete', role.name);
  await publish(env, await serverMembers(D, role.server_id), 'role_delete', { role_id: role.id, server_id: role.server_id });
  return json({ ok: true });
}
async function setMemberRole(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const uid = Number(m[2]);
  const rid = Number(m[3]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_ROLES, 'You need to be able to manage roles!');
  const role = await D.first('SELECT * FROM roles WHERE id=? AND server_id=?', rid, sid);
  if (!role || role.is_default) bad('No such role!', 404);
  if (!st.owner && role.position >= st.top) bad('That role is above yours!', 403);
  const target = await standing(D, sid, uid);
  if (!target) bad('That person is not in the server!', 404);
  if (!st.owner && target.top >= st.top && uid !== me.id) bad('That person ranks above you!', 403);
  if (x.req.method === 'PUT') await D.run('INSERT OR IGNORE INTO member_roles(server_id,user_id,role_id) VALUES(?,?,?)', sid, uid, rid);
  else await D.run('DELETE FROM member_roles WHERE server_id=? AND user_id=? AND role_id=?', sid, uid, rid);
  await audit(D, sid, me.id, x.req.method === 'PUT' ? 'role_give' : 'role_take', String(uid), role.name);
  const roles = (await D.all('SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?', sid, uid)).map((r) => r.role_id);
  await publish(env, await serverMembers(D, sid), 'member_update', { server_id: sid, user_id: uid, role_ids: roles });
  return json({ ok: true, role_ids: roles });
}

// ---------- members ----------
async function patchMember(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const uid = Number(m[2]);
  const st = await standing(D, sid, me.id);
  if (!st) bad('You are not in that server!', 403);
  const target = await standing(D, sid, uid);
  if (!target) bad('That person is not in the server!', 404);
  const b = await x.body();
  const sets = [];
  const vals = [];
  if (b.nick !== undefined) {
    const own = uid === me.id;
    if (own) need(st, P.CHANGE_NICK, 'You cannot change your nickname here!');
    else {
      need(st, P.MANAGE_NICKS, 'You cannot change other nicknames!');
      if (!st.owner && target.top >= st.top) bad('That person ranks above you!', 403);
    }
    sets.push('nick=?');
    vals.push(cleanName(b.nick, 32));
  }
  if (b.timeout !== undefined) {
    need(st, P.TIMEOUT, 'You cannot put people in a time-out!');
    if (uid === me.id || target.owner || (!st.owner && target.top >= st.top)) bad('You cannot time that person out!', 403);
    const mins = Math.max(0, Math.min(60 * 24 * 28, Number(b.timeout) || 0));
    sets.push('timeout_until=?');
    vals.push(mins ? Date.now() + mins * 60000 : 0);
    await audit(D, sid, me.id, mins ? 'timeout' : 'timeout_end', String(uid), mins + ' min');
  }
  if (sets.length) await D.run(`UPDATE members SET ${sets.join(', ')} WHERE server_id=? AND user_id=?`, ...vals, sid, uid);
  const row = await D.first('SELECT nick, timeout_until FROM members WHERE server_id=? AND user_id=?', sid, uid);
  await publish(env, await serverMembers(D, sid), 'member_update', { server_id: sid, user_id: uid, nick: row.nick, timeout: row.timeout_until });
  return json({ ok: true });
}
async function kickMember(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const uid = Number(m[2]);
  const st = await standing(D, sid, me.id);
  need(st, P.KICK, 'You cannot remove people!');
  const target = await standing(D, sid, uid);
  if (!target) bad('That person is not in the server!', 404);
  if (uid === me.id || target.owner || (!st.owner && target.top >= st.top)) bad('You cannot remove that person!', 403);
  await leaveVoice(env, D, uid);
  await D.batch([D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', sid, uid), D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=?', sid, uid)]);
  await audit(D, sid, me.id, 'kick', String(uid));
  await publish(env, [uid], 'server_delete', { server_id: sid });
  await publish(env, await serverMembers(D, sid), 'member_remove', { server_id: sid, user_id: uid });
  return json({ ok: true });
}
async function banMember(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const uid = Number(m[2]);
  const st = await standing(D, sid, me.id);
  need(st, P.BAN, 'You cannot ban people!');
  const target = await standing(D, sid, uid);
  if (target && (uid === me.id || target.owner || (!st.owner && target.top >= st.top))) bad('You cannot ban that person!', 403);
  const srv = await D.first('SELECT owner_id FROM servers WHERE id=?', sid);
  if (uid === srv.owner_id || uid === me.id) bad('You cannot ban that person!', 403);
  const b = await x.body();
  await leaveVoice(env, D, uid);
  await D.batch([
    D.stmt('INSERT OR REPLACE INTO bans(server_id,user_id,reason,by_id,created) VALUES(?,?,?,?,?)', sid, uid, clean(b.reason, 200), me.id, Date.now()),
    D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', sid, uid),
    D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=?', sid, uid),
  ]);
  await audit(D, sid, me.id, 'ban', String(uid), clean(b.reason, 100));
  await publish(env, [uid], 'server_delete', { server_id: sid });
  await publish(env, await serverMembers(D, sid), 'member_remove', { server_id: sid, user_id: uid });
  return json({ ok: true });
}
async function unban(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.BAN, 'You cannot unban people!');
  await D.run('DELETE FROM bans WHERE server_id=? AND user_id=?', sid, Number(m[2]));
  await audit(D, sid, me.id, 'unban', m[2]);
  return json({ ok: true });
}
async function listBans(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.BAN, 'You cannot see the ban list!');
  const rows = await D.all('SELECT user_id, reason, created FROM bans WHERE server_id=? ORDER BY created DESC LIMIT 200', sid);
  const us = await usersById(D, rows.map((r) => r.user_id));
  return json({ bans: rows.map((r) => ({ user: brief(us.get(r.user_id)), reason: r.reason, created: r.created })) });
}

// ---------- invites ----------
const code = () => hex(crypto.getRandomValues(new Uint8Array(4)));
async function createInvite(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.CREATE_INVITE, 'You cannot make invites here!');
  await rate(D, 'inv:' + me.id, 20, 3600);
  const b = await x.body();
  const maxUses = Math.max(0, Math.min(1000, Number(b.max_uses) || 0));
  const hours = Math.max(0, Math.min(24 * 90, b.hours === undefined ? 24 * 7 : Number(b.hours) || 0));
  const c = code();
  await D.run('INSERT INTO invites(code,server_id,creator_id,max_uses,expires,created) VALUES(?,?,?,?,?,?)', c, sid, me.id, maxUses, hours ? Date.now() + hours * 3600000 : 0, Date.now());
  await audit(D, sid, me.id, 'invite_create', c);
  return json({ code: c });
}
async function listInvites(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can see all invites!');
  const rows = await D.all('SELECT * FROM invites WHERE server_id=? ORDER BY created DESC LIMIT 100', sid);
  return json({ invites: rows });
}
async function deleteInvite(x, m) {
  const { D, me } = x;
  const inv = await D.first('SELECT * FROM invites WHERE code=?', m[1]);
  if (!inv) bad('No such invite!', 404);
  const st = await standing(D, inv.server_id, me.id);
  if (inv.creator_id !== me.id) need(st, P.MANAGE_SERVER, 'You cannot remove that invite!');
  await D.run('DELETE FROM invites WHERE code=?', inv.code);
  return json({ ok: true });
}
async function peekInvite(x, m) {
  const { D } = x;
  const inv = await D.first('SELECT i.*, s.name, s.icon, s.description, s.color FROM invites i JOIN servers s ON s.id=i.server_id WHERE i.code=?', String(m[1]).toLowerCase());
  if (!inv || (inv.expires && inv.expires < Date.now()) || (inv.max_uses && inv.uses >= inv.max_uses)) bad('That invite is not valid anymore!', 404);
  const n = await D.first('SELECT COUNT(*) AS n FROM members WHERE server_id=?', inv.server_id);
  return json({ server: { id: inv.server_id, name: inv.name, icon: inv.icon || null, description: inv.description, color: inv.color, members: n.n } });
}
async function useInvite(x, m) {
  const { D, me, env } = x;
  await rate(D, 'join:' + me.id, 20, 3600);
  const inv = await D.first('SELECT * FROM invites WHERE code=?', String(m[1]).toLowerCase());
  if (!inv || (inv.expires && inv.expires < Date.now()) || (inv.max_uses && inv.uses >= inv.max_uses)) bad('That invite is not valid anymore!', 404);
  if (await D.first('SELECT 1 AS x FROM bans WHERE server_id=? AND user_id=?', inv.server_id, me.id)) bad('You are banned from that server!', 403);
  if (await D.first('SELECT 1 AS x FROM members WHERE server_id=? AND user_id=?', inv.server_id, me.id)) return json({ server_id: inv.server_id, already: true });
  if ((await D.first('SELECT COUNT(*) AS n FROM members WHERE user_id=?', me.id)).n >= 100) bad('You can be in up to 100 servers!');
  await D.run('INSERT INTO members(server_id,user_id,joined) VALUES(?,?,?)', inv.server_id, me.id, Date.now());
  await D.run('UPDATE invites SET uses=uses+1 WHERE code=?', inv.code);
  await sys(x, inv.server_id, `Welcome, ${me.display || me.username}! They joined with an invite.`);
  await publish(env, await serverMembers(D, inv.server_id), 'member_add', { server_id: inv.server_id, user: { ...brief(me), nick: '', role_ids: [], status: 'online' } });
  if (x.ctx) x.ctx.waitUntil(runBotsFor(env, D, { type: 'join', server_id: inv.server_id, channel_id: 0, message_id: 0, fields: { user: me.username, display: me.display || me.username, user_id: me.id } }));
  return json({ server_id: inv.server_id });
}

// ---------- custom emojis ----------
async function addEmoji(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_EMOJIS, 'You cannot add emojis here!');
  const b = await x.body(512 * 1024);
  const name = String(b.name || '').trim();
  if (!EMOJI_NAME.test(name)) bad('Emoji names are 2 to 32 letters, numbers and underscores!');
  if (await D.first('SELECT 1 AS x FROM emojis WHERE server_id=? AND name=?', sid, name)) bad('This server already has an emoji with that name!', 409);
  if ((await D.first('SELECT COUNT(*) AS n FROM emojis WHERE server_id=?', sid)).n >= 100) bad('A server can have up to 100 custom emojis!');
  const { bytes, mime } = imageFromDataUrl(b.image, 256 * 1024);
  const blob = await saveBlob(D, { kind: 'emoji', mime, name, owner: me.id, bytes });
  const row = await D.first('INSERT INTO emojis(server_id,name,blob_id,animated,creator_id,created) VALUES(?,?,?,?,?,?) RETURNING id, server_id, name, blob_id, animated', sid, name, blob, isAnimated(bytes, mime), me.id, Date.now());
  await audit(D, sid, me.id, 'emoji_create', name);
  await publish(env, await serverMembers(D, sid), 'emoji_add', { emoji: row });
  return json({ emoji: row });
}
async function patchEmoji(x, m) {
  const { D, me, env } = x;
  const e = await D.first('SELECT * FROM emojis WHERE id=?', Number(m[1]));
  if (!e) bad('No such emoji!', 404);
  const st = await standing(D, e.server_id, me.id);
  need(st, P.MANAGE_EMOJIS, 'You cannot change emojis here!');
  const name = String((await x.body()).name || '').trim();
  if (!EMOJI_NAME.test(name)) bad('Emoji names are 2 to 32 letters, numbers and underscores!');
  if (await D.first('SELECT 1 AS x FROM emojis WHERE server_id=? AND name=? AND id!=?', e.server_id, name, e.id)) bad('This server already has an emoji with that name!', 409);
  await D.run('UPDATE emojis SET name=? WHERE id=?', name, e.id);
  const row = { id: e.id, server_id: e.server_id, name, blob_id: e.blob_id, animated: e.animated };
  await publish(env, await serverMembers(D, e.server_id), 'emoji_update', { emoji: row });
  return json({ emoji: row });
}
async function deleteEmoji(x, m) {
  const { D, me, env } = x;
  const e = await D.first('SELECT * FROM emojis WHERE id=?', Number(m[1]));
  if (!e) bad('No such emoji!', 404);
  const st = await standing(D, e.server_id, me.id);
  need(st, P.MANAGE_EMOJIS, 'You cannot remove emojis here!');
  await D.batch([D.stmt('DELETE FROM emojis WHERE id=?', e.id), D.stmt('DELETE FROM reactions WHERE emoji=?', 'c:' + e.id)]);
  await dropBlob(D, e.blob_id);
  await audit(D, e.server_id, me.id, 'emoji_delete', e.name);
  await publish(env, await serverMembers(D, e.server_id), 'emoji_delete', { emoji_id: e.id, server_id: e.server_id });
  return json({ ok: true });
}

// ---------- direct messages, group chats ----------
async function openDm(x) {
  const { D, me, env } = x;
  const b = await x.body();
  const ids = [...new Set((Array.isArray(b.users) ? b.users : [b.user]).map(Number).filter((n) => n && n !== me.id))].slice(0, 9);
  if (!ids.length) bad('Pick someone to talk to!');
  for (const id of ids) if (!(await D.first('SELECT 1 AS x FROM users WHERE id=? AND suspended=0', id))) bad('That person does not exist!', 404);
  if (ids.length === 1) {
    const blocked = await D.first("SELECT 1 AS x FROM friends WHERE ((user_id=? AND other_id=?) OR (user_id=? AND other_id=?)) AND state='blocked'", ids[0], me.id, me.id, ids[0]);
    if (blocked) bad('You cannot message this person!', 403);
    const pair = [me.id, ids[0]].sort((a, c) => a - c).join('-');
    let ch = await D.first('SELECT * FROM channels WHERE pair=?', pair);
    if (!ch) {
      ch = await D.first("INSERT INTO channels(server_id,type,name,pair,created) VALUES(NULL,'dm','',?,?) RETURNING *", pair, Date.now());
      await D.batch([D.stmt('INSERT INTO dm_members(channel_id,user_id) VALUES(?,?)', ch.id, me.id), D.stmt('INSERT INTO dm_members(channel_id,user_id) VALUES(?,?)', ch.id, ids[0])]);
    }
    return json({ channel: await dmOut(D, ch) });
  }
  const ch = await D.first("INSERT INTO channels(server_id,type,name,owner_id,created) VALUES(NULL,'group',?,?,?) RETURNING *", cleanName(b.name, 60), me.id, Date.now());
  await D.batch([me.id, ...ids].map((u) => D.stmt('INSERT INTO dm_members(channel_id,user_id) VALUES(?,?)', ch.id, u)));
  const out = await dmOut(D, ch);
  await publish(env, ids, 'dm_create', { channel: out });
  return json({ channel: out });
}
async function dmOut(D, c) {
  const members = (await D.all('SELECT user_id AS id FROM dm_members WHERE channel_id=?', c.id)).map((r) => r.id);
  const us = await usersById(D, members);
  return { ...channelOut(c), members: members.map((id) => brief(us.get(id))), owner_id: c.owner_id };
}
async function patchGroup(x, m) {
  const { D, me, env } = x;
  const { ch, dm } = await channelFor(D, me.id, Number(m[1]));
  if (!dm || ch.type !== 'group') bad('That is not a group chat!');
  const b = await x.body();
  if (b.name !== undefined) await D.run('UPDATE channels SET name=? WHERE id=?', cleanName(b.name, 60), ch.id);
  if (Array.isArray(b.add)) {
    const n = (await D.first('SELECT COUNT(*) AS n FROM dm_members WHERE channel_id=?', ch.id)).n;
    for (const id of b.add.map(Number).filter(Boolean).slice(0, 10 - n)) if (await D.first('SELECT 1 AS x FROM users WHERE id=?', id)) await D.run('INSERT OR IGNORE INTO dm_members(channel_id,user_id) VALUES(?,?)', ch.id, id);
  }
  const out = await dmOut(D, await D.first('SELECT * FROM channels WHERE id=?', ch.id));
  await publish(env, out.members.map((u) => u.id), 'dm_update', { channel: out });
  return json({ channel: out });
}
async function leaveGroup(x, m) {
  const { D, me, env } = x;
  const { ch, dm } = await channelFor(D, me.id, Number(m[1]));
  if (!dm || ch.type !== 'group') bad('You can only leave group chats!');
  await D.run('DELETE FROM dm_members WHERE channel_id=? AND user_id=?', ch.id, me.id);
  await publish(env, [me.id], 'dm_delete', { channel_id: ch.id });
  const out = await dmOut(D, ch);
  await publish(env, out.members.map((u) => u.id), 'dm_update', { channel: out });
  return json({ ok: true });
}

// ---------- friends and blocks ----------
async function friendAction(x) {
  const { D, me, env } = x;
  const b = await x.body();
  const other = Number(b.user);
  if (!other || other === me.id) bad('Pick another person!');
  if (!(await D.first('SELECT 1 AS x FROM users WHERE id=?', other))) bad('That person does not exist!', 404);
  const mine = await D.first('SELECT state FROM friends WHERE user_id=? AND other_id=?', me.id, other);
  const theirs = await D.first('SELECT state FROM friends WHERE user_id=? AND other_id=?', other, me.id);
  const set = (a, c, s) => D.run('INSERT INTO friends(user_id,other_id,state,created) VALUES(?,?,?,?) ON CONFLICT(user_id,other_id) DO UPDATE SET state=excluded.state', a, c, s, Date.now());
  const del = (a, c) => D.run('DELETE FROM friends WHERE user_id=? AND other_id=?', a, c);
  let note = null;
  if (b.action === 'add') {
    if (theirs && theirs.state === 'blocked') bad('You cannot send that person a request!', 403);
    if (mine && mine.state === 'blocked') bad('Unblock them first!');
    if (theirs && theirs.state === 'outgoing') {
      await set(me.id, other, 'friends');
      await set(other, me.id, 'friends');
      note = 'friends';
    } else if (!mine) {
      await rate(D, 'fr:' + me.id, 30, 3600);
      await set(me.id, other, 'outgoing');
      await set(other, me.id, 'incoming');
      note = 'outgoing';
    }
  } else if (b.action === 'remove') {
    if (mine && mine.state !== 'blocked') {
      await del(me.id, other);
      if (theirs && theirs.state !== 'blocked') await del(other, me.id);
    }
  } else if (b.action === 'block') {
    await set(me.id, other, 'blocked');
    if (theirs && theirs.state !== 'blocked') await del(other, me.id);
  } else if (b.action === 'unblock') {
    if (mine && mine.state === 'blocked') await del(me.id, other);
  } else bad('Unknown friend action!');
  const state = (await D.first('SELECT state FROM friends WHERE user_id=? AND other_id=?', me.id, other))?.state || null;
  const theirState = (await D.first('SELECT state FROM friends WHERE user_id=? AND other_id=?', other, me.id))?.state || null;
  const us = await usersById(D, [me.id, other]);
  await publish(env, [me.id], 'friend_update', { user: brief(us.get(other)), state });
  if (theirState !== 'blocked' || state === 'blocked') await publish(env, [other], 'friend_update', { user: brief(us.get(me.id)), state: theirState });
  void note;
  return json({ state });
}
async function findUser(x) {
  const { D, me, url } = x;
  const q = clean(url.searchParams.get('q') || '', 40).trim();
  if (q.length < 2) bad('Type at least 2 letters!');
  await rate(D, 'find:' + me.id, 40, 60);
  const like = q.replace(/[%_\\]/g, (c) => '\\' + c) + '%';
  const rows = await D.all("SELECT id, username, display, color, avatar FROM users WHERE suspended=0 AND (username LIKE ? ESCAPE '\\' OR display LIKE ? ESCAPE '\\') AND id!=? ORDER BY username LIMIT 12", like, like, me.id);
  return json({ users: rows.map(brief) });
}

// ---------- files ----------
const FILE_MAX = 8 * 1024 * 1024;
// audio and video files are recognised by their first bytes (never by what the uploader claims), so the player can play them
function sniffMedia(b, name) {
  const ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1] || '';
  const s4 = String.fromCharCode(...b.subarray(0, 4));
  if (s4 === 'OggS') return /^(ogv|ogm)$/i.test(ext) ? 'video/ogg' : 'audio/ogg';
  if (s4 === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WAVE') return 'audio/wav';
  if (s4 === 'fLaC') return 'audio/flac';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return /^weba$/i.test(ext) ? 'audio/webm' : 'video/webm';
  if (String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') return /^M4[ABP]/.test(String.fromCharCode(...b.subarray(8, 12))) ? 'audio/mp4' : 'video/mp4';
  if (s4.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}
async function uploadFile(x) {
  const { D, me, req, url } = x;
  await rate(D, 'up:' + me.id, 20, 600);
  const len = Number(req.headers.get('content-length') || 0);
  if (len > FILE_MAX) bad('Files can be up to 8 MB!', 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) bad('That file is empty!');
  if (bytes.length > FILE_MAX) bad('Files can be up to 8 MB!', 413);
  const name = clean(decodeURIComponent(url.searchParams.get('name') || 'file'), 120).replace(/[\\/]/g, '_') || 'file';
  const img = sniffImage(bytes);
  const mime = img || sniffMedia(bytes, name) || 'application/octet-stream';
  const id = await saveBlob(D, { kind: 'file', mime, name, owner: me.id, bytes });
  return json({ id, name, mime, size: bytes.length });
}
// pictures can be shown inline; everything else is always downloaded, never run
export async function serveBlob(x, m) {
  const { D, req } = x;
  const b = await readBlob(D, Number(m[1]));
  if (!b) return new Response('Not found', { status: 404 });
  const media = /^(audio|video)\//.test(b.mime);
  const inline = b.mime.startsWith('image/') || media;
  const headers = {
    'content-type': b.mime,
    'accept-ranges': 'bytes',
    'cache-control': b.kind === 'file' ? 'private, max-age=3600' : 'public, max-age=86400',
    'content-disposition': (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(b.name || 'file'),
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  };
  // players ask for a slice (a Range) so they can jump around in a file
  const rg = /^bytes=(\d*)-(\d*)$/.exec((req && req.headers.get('range')) || '');
  if (rg && (rg[1] || rg[2])) {
    const total = b.bytes.length;
    let start = rg[1] ? Number(rg[1]) : Math.max(0, total - Number(rg[2]));
    let end = rg[1] && rg[2] ? Math.min(Number(rg[2]), total - 1) : total - 1;
    if (start > end || start >= total) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + total } });
    const part = b.bytes.subarray(start, end + 1);
    return new Response(part, { status: 206, headers: { ...headers, 'content-length': String(part.length), 'content-range': 'bytes ' + start + '-' + end + '/' + total } });
  }
  return new Response(b.bytes, { headers: { ...headers, 'content-length': String(b.bytes.length) } });
}

// ---------- audit log ----------
async function auditLog(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.VIEW_AUDIT, 'You cannot see the audit log!');
  const rows = await D.all('SELECT * FROM audit WHERE server_id=? ORDER BY id DESC LIMIT 100', sid);
  const us = await usersById(D, rows.map((r) => r.actor_id));
  return json({ entries: rows.map((r) => ({ id: r.id, actor: brief(us.get(r.actor_id)), action: r.action, target: r.target, detail: r.detail, created: r.created })) });
}

// ---------- sign-in devices, admin ----------
async function listSessions(x) {
  const { D, me } = x;
  const rows = await D.all('SELECT hash, created, ua FROM sessions WHERE user_id=? ORDER BY created DESC LIMIT 20', me.id);
  const mine = (await (await import('./lib.js')).sha256(me.sid));
  return json({ sessions: rows.map((r) => ({ id: r.hash.slice(0, 16), created: r.created, ua: r.ua, current: r.hash === mine })) });
}
async function dropSession(x, m) {
  const { D, me } = x;
  await D.run('DELETE FROM sessions WHERE user_id=? AND substr(hash,1,16)=?', me.id, m[1]);
  return json({ ok: true });
}
async function adminStats(x) {
  const { D, env, me } = x;
  if (!(env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).includes(me.username.toLowerCase())) bad('Admins only!', 403);
  const n = async (t) => (await D.first(`SELECT COUNT(*) AS n FROM ${t}`)).n;
  return json({ users: await n('users'), servers: await n('servers'), channels: await n('channels'), messages: await n('messages'), emojis: await n('emojis') });
}
async function adminSuspend(x, m) {
  const { D, env, me } = x;
  if (!(env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).includes(me.username.toLowerCase())) bad('Admins only!', 403);
  const b = await x.body();
  const id = Number(m[1]);
  await D.run('UPDATE users SET suspended=? WHERE id=?', b.suspended ? 1 : 0, id);
  if (b.suspended) {
    await D.run('DELETE FROM sessions WHERE user_id=?', id);
    try {
      await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/kick', { method: 'POST', body: JSON.stringify({ uid: id }) });
    } catch (e) {
      /* fine */
    }
  }
  return json({ ok: true });
}

export const routes2 = [
  ['POST', /^\/api\/servers\/(\d+)\/roles$/, createRole],
  ['PATCH', /^\/api\/roles\/(\d+)$/, patchRole],
  ['DELETE', /^\/api\/roles\/(\d+)$/, deleteRole],
  ['PUT', /^\/api\/servers\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/, setMemberRole],
  ['DELETE', /^\/api\/servers\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/, setMemberRole],
  ['PATCH', /^\/api\/servers\/(\d+)\/members\/(\d+)$/, patchMember],
  ['DELETE', /^\/api\/servers\/(\d+)\/members\/(\d+)$/, kickMember],
  ['PUT', /^\/api\/servers\/(\d+)\/bans\/(\d+)$/, banMember],
  ['DELETE', /^\/api\/servers\/(\d+)\/bans\/(\d+)$/, unban],
  ['GET', /^\/api\/servers\/(\d+)\/bans$/, listBans],
  ['POST', /^\/api\/servers\/(\d+)\/invites$/, createInvite],
  ['GET', /^\/api\/servers\/(\d+)\/invites$/, listInvites],
  ['DELETE', /^\/api\/invites\/([a-f0-9]{8})$/, deleteInvite],
  ['GET', /^\/api\/invites\/([a-fA-F0-9]{8})$/, peekInvite, { public: true }],
  ['POST', /^\/api\/invites\/([a-fA-F0-9]{8})\/join$/, useInvite],
  ['POST', /^\/api\/servers\/(\d+)\/emojis$/, addEmoji],
  ['PATCH', /^\/api\/emojis\/(\d+)$/, patchEmoji],
  ['DELETE', /^\/api\/emojis\/(\d+)$/, deleteEmoji],
  ['POST', /^\/api\/dms$/, openDm],
  ['PATCH', /^\/api\/dms\/(\d+)$/, patchGroup],
  ['DELETE', /^\/api\/dms\/(\d+)$/, leaveGroup],
  ['POST', /^\/api\/friends$/, friendAction],
  ['GET', /^\/api\/find$/, findUser],
  ['POST', /^\/api\/files$/, uploadFile],
  ['GET', /^\/api\/blob\/(\d+)$/, serveBlob, { public: true, raw: true }],
  ['GET', /^\/api\/servers\/(\d+)\/audit$/, auditLog],
  ['GET', /^\/api\/sessions$/, listSessions],
  ['DELETE', /^\/api\/sessions\/([a-f0-9]{16})$/, dropSession],
  ['GET', /^\/api\/admin\/stats$/, adminStats],
  ['POST', /^\/api\/admin\/users\/(\d+)\/suspend$/, adminSuspend],
];
void hydrate;
void can;
