// Core pieces of the Phosphor API that every route uses: who can see what, who to tell, how messages look when they are sent out.

import { bad, channelVisible, inList, standing, chanStanding, P, can } from './lib.js';

// ---------- telling people (through the Hub) ----------
export async function publish(env, to, t, d) {
  const ids = [...new Set((to || []).filter((x) => x != null))];
  if (!ids.length) return;
  try {
    const stub = env.HUB.get(env.HUB.idFromName('main'));
    await stub.fetch('https://hub/publish', { method: 'POST', body: JSON.stringify({ to: ids, event: { t, d } }) });
  } catch (e) {
    console.error('publish failed', e && e.message);
  }
}
export async function onlineOf(env, ids) {
  try {
    const stub = env.HUB.get(env.HUB.idFromName('main'));
    const r = await stub.fetch('https://hub/online', { method: 'POST', body: JSON.stringify({ ids }) });
    return await r.json();
  } catch (e) {
    return {};
  }
}

// ---------- people ----------
export const tagOut = (u) => (u && u.tag ? { t: u.tag, i: u.tag_icon || '', c: u.tag_color || '' } : undefined);
export const brief = (u) => (u ? { id: u.id, username: u.username, display: u.display || u.username, color: u.color, avatar: u.avatar || null, bot: !!u.bot, tag: tagOut(u) } : { id: 0, username: 'deleted', display: 'Deleted user', color: '#94a3b8', avatar: null });
export async function usersById(D, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < list.length; i += 80) {
    const part = list.slice(i, i + 80);
    const rows = await D.all(`SELECT u.id, u.username, u.display, u.color, u.avatar, u.bot, s.tag, s.tag_icon, s.tag_color FROM users u LEFT JOIN servers s ON s.id=u.tag_server AND s.tag!='' AND EXISTS (SELECT 1 FROM members m WHERE m.server_id=s.id AND m.user_id=u.id) WHERE u.id IN (${inList(part.length)})`, ...part);
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}
export const serverIdsOf = async (D, userId) => (await D.all('SELECT server_id FROM members WHERE user_id=?', userId)).map((r) => r.server_id);

// everyone who shares a server with this person, plus their friends: who to tell when they go online
export async function audienceOf(D, userId) {
  const rows = await D.all('SELECT DISTINCT m2.user_id AS id FROM members m1 JOIN members m2 ON m2.server_id=m1.server_id WHERE m1.user_id=? LIMIT 3000', userId);
  const fr = await D.all("SELECT other_id AS id FROM friends WHERE user_id=? AND state='friends'", userId);
  return [...new Set(rows.concat(fr).map((r) => r.id))];
}

// ---------- channels ----------
// the channel, and what the person may do in it. Throws if it does not exist or they may not look.
export async function channelFor(D, userId, channelId) {
  const ch = await D.first('SELECT * FROM channels WHERE id=?', channelId);
  if (!ch) bad('That channel does not exist!', 404);
  if (ch.server_id == null) {
    const m = await D.first('SELECT 1 AS x FROM dm_members WHERE channel_id=? AND user_id=?', channelId, userId);
    if (!m) bad('That conversation is not yours!', 403);
    return { ch, st: null, dm: true };
  }
  const st = await standing(D, ch.server_id, userId);
  if (!st) bad('You are not in that server!', 403);
  if (!channelVisible(ch, st)) bad('You cannot see that channel!', 403);
  return { ch, st: await chanStanding(D, ch, st), dm: false };
}
// the people who can see a channel right now
export async function viewers(D, ch) {
  if (ch.server_id == null) return (await D.all('SELECT user_id AS id FROM dm_members WHERE channel_id=?', ch.id)).map((r) => r.id);
  const all = (await D.all('SELECT user_id AS id FROM members WHERE server_id=?', ch.server_id)).map((r) => r.id);
  if (!ch.roles) return all;
  let list = [];
  try {
    list = JSON.parse(ch.roles);
  } catch (e) {
    return all;
  }
  const srv = await D.first('SELECT owner_id FROM servers WHERE id=?', ch.server_id);
  const adminRoles = (await D.all('SELECT id FROM roles WHERE server_id=? AND (perms & ?) != 0', ch.server_id, P.ADMIN)).map((r) => r.id);
  const wanted = [...new Set(list.concat(adminRoles))];
  const ok = new Set([srv.owner_id]);
  try { for (const u of ch.users ? JSON.parse(ch.users) : []) ok.add(u); } catch (e) { /* no people list */ }
  if (wanted.length) for (const r of await D.all(`SELECT DISTINCT user_id AS id FROM member_roles WHERE server_id=? AND role_id IN (${inList(wanted.length)})`, ch.server_id, ...wanted)) ok.add(r.id);
  return all.filter((id) => ok.has(id));
}
export const serverMembers = async (D, serverId) => (await D.all('SELECT user_id AS id FROM members WHERE server_id=?', serverId)).map((r) => r.id);

export const channelOut = (c) => ({ id: c.id, server_id: c.server_id, type: c.type, name: c.name, topic: c.topic, category: c.category, position: c.position, slowmode: c.slowmode, locked: !!c.locked, roles: c.roles ? JSON.parse(c.roles) : null, users: c.roles && c.users ? JSON.parse(c.users) : [], board_size: c.board_size || 'medium', icon: c.icon || '', last_message: c.last_message, parent_id: c.parent_id || null, starter_id: c.starter_id || null, owner_id: c.owner_id || null });
export const serverOut = (s) => ({ tag: s.tag || '', tag_icon: s.tag_icon || '', tag_color: s.tag_color || '', id: s.id, name: s.name, icon: s.icon || null, banner: s.banner || null, owner_id: s.owner_id, description: s.description, color: s.color, created: s.created, system_channel: s.system_channel || null, discoverable: !!s.discoverable, tags: s.tags || '' });
export function parseStyle(t) {
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch (e) {
    return null;
  }
}
export const roleOut = (r) => ({ id: r.id, server_id: r.server_id, name: r.name, color: r.color, perms: r.perms, position: r.position, hoist: !!r.hoist, mentionable: !!r.mentionable, is_default: !!r.is_default, style: parseStyle(r.style), icon: r.icon || '' });

// ---------- messages ----------
export async function hydrate(D, rows, meId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const users = await usersById(D, rows.map((r) => r.author_id));
  const files = [];
  const reacts = [];
  const whoReacted = new Map();   // "message|emoji" -> the first people who reacted (shown in the hover tip right away)
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    files.push(...(await D.all(`SELECT message_id, blob_id, name, mime, size FROM msg_files WHERE message_id IN (${inList(part.length)})`, ...part)));
    reacts.push(...(await D.all(`SELECT message_id, emoji, COUNT(*) AS n, MAX(user_id=?) AS me FROM reactions WHERE message_id IN (${inList(part.length)}) GROUP BY message_id, emoji ORDER BY MIN(rowid)`, meId, ...part)));
    for (const w of await D.all(`SELECT message_id, emoji, user_id FROM reactions WHERE message_id IN (${inList(part.length)}) ORDER BY rowid`, ...part)) {
      const k = w.message_id + '|' + w.emoji;
      const l = whoReacted.get(k) || whoReacted.set(k, []).get(k);
      if (l.length < 10) l.push(w.user_id);
    }
  }
  const reactUsers = await usersById(D, [...new Set([...whoReacted.values()].flat())]);
  const polls = new Map();
  for (const m of rows.filter((r) => r.kind === 'poll')) {
    const p = await D.first('SELECT * FROM polls WHERE message_id=?', m.id);
    if (!p) continue;
    const opts = await D.all('SELECT idx, label FROM poll_options WHERE message_id=? ORDER BY idx', m.id);
    const votes = await D.all('SELECT idx, COUNT(*) AS n, MAX(user_id=?) AS me FROM poll_votes WHERE message_id=? GROUP BY idx', meId, m.id);
    const total = (await D.first('SELECT COUNT(DISTINCT user_id) AS n FROM poll_votes WHERE message_id=?', m.id)).n;
    const kind = p.kind || 'choice', stars = p.stars || 5, out = { question: p.question, kind, stars, multi: !!p.multi, ends: p.ends, total, options: opts.map((o) => { const v = votes.find((x) => x.idx === o.idx); return { idx: o.idx, label: o.label, count: v ? v.n : 0, me: !!(v && v.me) }; }) };
    if (kind === 'stars') {
      // a rating poll keeps its votes as the star number (1 to stars): the average, how many people gave each star, and my own rating
      out.dist = Array.from({ length: stars }, (_, i) => { const v = votes.find((x) => x.idx === i + 1); return v ? v.n : 0; });
      out.avg = total ? votes.reduce((t, v) => t + v.idx * v.n, 0) / total : 0;
      const mine = votes.find((v) => v.me); out.mine = mine ? mine.idx : 0;
    }
    polls.set(m.id, out);
  }
  const replyIds = [...new Set(rows.map((r) => r.reply_to).filter(Boolean))];
  const replies = new Map();
  for (let i = 0; i < replyIds.length; i += 80) {
    const part = replyIds.slice(i, i + 80);
    for (const r of await D.all(`SELECT id, author_id, content FROM messages WHERE id IN (${inList(part.length)})`, ...part)) replies.set(r.id, r);
  }
  const replyUsers = await usersById(D, [...replies.values()].map((r) => r.author_id));
  return rows.map((r) => {
    const rp = r.reply_to ? replies.get(r.reply_to) : null;
    let mentions = { users: [], roles: [], everyone: false };
    if (r.mentions) {
      try {
        mentions = JSON.parse(r.mentions);
      } catch (e) {
        /* none */
      }
    }
    return {
      id: r.id,
      channel_id: r.channel_id,
      author: brief(users.get(r.author_id)),
      content: r.content,
      created: r.created,
      edited: r.edited || 0,
      pinned: !!r.pinned,
      kind: r.kind,
      splash: r.splash || '',
      reply_to: r.reply_to || null,
      reply: r.reply_to ? (rp ? { id: rp.id, author: brief(replyUsers.get(rp.author_id)), content: rp.content.slice(0, 140) } : { id: r.reply_to, deleted: true }) : null,
      mentions,
      poll: polls.get(r.id) || null,
      files: files.filter((f) => f.message_id === r.id).map((f) => ({ id: f.blob_id, name: f.name, mime: f.mime, size: f.size })),
      reactions: reacts.filter((x) => x.message_id === r.id).map((x) => ({ emoji: x.emoji, count: x.n, me: !!x.me, users: (whoReacted.get(x.message_id + '|' + x.emoji) || []).map((id) => brief(reactUsers.get(id))) })),
    };
  });
}
export const messageById = async (D, id) => D.first('SELECT * FROM messages WHERE id=?', id);

// who an @ in a message reaches: people named with <@id>, roles with <@&id>, and @everyone / @here
export async function mentionsOf(D, content, ch, st) {
  const users = [...new Set([...content.matchAll(/<@(\d{1,12})>/g)].map((m) => Number(m[1])))].slice(0, 50);
  let roles = [...new Set([...content.matchAll(/<@&(\d{1,12})>/g)].map((m) => Number(m[1])))].slice(0, 20);
  let everyone = /(^|\s)@(everyone|here)\b/.test(content);
  if (ch.server_id == null) {
    roles = [];
    everyone = false;
  } else {
    if (everyone && !can(st, P.MENTION_EVERYONE)) everyone = false;
    if (roles.length) {
      const ok = await D.all(`SELECT id, mentionable FROM roles WHERE server_id=? AND id IN (${inList(roles.length)})`, ch.server_id, ...roles);
      roles = ok.filter((r) => r.mentionable || can(st, P.MENTION_EVERYONE)).map((r) => r.id);
    }
  }
  return { users, roles, everyone };
}
// the people who should get a mention notice for a message
export async function mentionTargets(D, ch, mentions, viewersList) {
  const vs = new Set(viewersList);
  const out = new Set(mentions.users.filter((u) => vs.has(u)));
  if (mentions.everyone) for (const v of vs) out.add(v);
  if (mentions.roles.length) for (const r of await D.all(`SELECT DISTINCT user_id AS id FROM member_roles WHERE server_id=? AND role_id IN (${inList(mentions.roles.length)})`, ch.server_id, ...mentions.roles)) if (vs.has(r.id)) out.add(r.id);
  return out;
}

export async function audit(D, serverId, actorId, action, target = '', detail = '') {
  await D.run('INSERT INTO audit(server_id,actor_id,action,target,detail,created) VALUES(?,?,?,?,?,?)', serverId, actorId, action, String(target).slice(0, 80), String(detail).slice(0, 200), Date.now());
}
