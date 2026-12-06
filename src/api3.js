// Phosphor API, part 3: voice channels (the browsers talk to each other, we only pass the hellos along), threads, polls and webhooks.

import { bad, json, clean, cleanName, rate, standing, need, can, P, hex, readJson } from './lib.js';
import { publish, brief, usersById, channelFor, viewers, serverMembers, channelOut, hydrate, audit } from './core.js';

// ---------- voice ----------
async function voiceList(D, channelId) {
  const rows = await D.all('SELECT user_id, muted, deaf FROM voice_states WHERE channel_id=? ORDER BY joined', channelId);
  const us = await usersById(D, rows.map((r) => r.user_id));
  return rows.map((r) => ({ user: brief(us.get(r.user_id)), muted: !!r.muted, deaf: !!r.deaf }));
}
export async function leaveVoice(env, D, userId) {
  const cur = await D.first('SELECT * FROM voice_states WHERE user_id=?', userId);
  if (!cur) return;
  await D.run('DELETE FROM voice_states WHERE user_id=?', userId);
  await publish(env, await serverMembers(D, cur.server_id), 'voice_state', { channel_id: cur.channel_id, server_id: cur.server_id, user_id: userId, left: true });
}
// STUN finds a direct path; TURN relays the call when the networks will not connect directly (most home and phone networks need it sometimes).
// With a Cloudflare TURN key (secrets TURN_KEY_ID and TURN_KEY_API_TOKEN) short-lived private credentials are made for every call; without them the free
// public Open Relay servers are added so calls still have a way through.
async function iceServers(env) {
  const list = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  try {
    if (env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) {
      const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + env.TURN_KEY_ID + '/credentials/generate', { method: 'POST', headers: { authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }) });
      if (r.ok) { const j = await r.json(); if (j && j.iceServers) { list.push(...(Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers])); return list; } }
    }
  } catch (e) { /* fall back to the public relays */ }
  list.push({ urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' });
  return list;
}
async function joinVoice(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'voice') bad('That is not a voice channel!');
  need(st, P.CONNECT, 'You cannot join voice channels here!');
  if (st.timeout > Date.now()) bad('You are in a time-out right now!', 403);
  await rate(D, 'vj:' + me.id, 30, 600);
  const n = (await D.first('SELECT COUNT(*) AS n FROM voice_states WHERE channel_id=? AND user_id!=?', ch.id, me.id)).n;
  if (n >= 8) bad('This voice channel is full (8 people)!');
  await leaveVoice(env, D, me.id);
  await D.run('INSERT INTO voice_states(user_id,channel_id,server_id,joined) VALUES(?,?,?,?)', me.id, ch.id, ch.server_id, Date.now());
  const list = await voiceList(D, ch.id);
  await publish(env, await serverMembers(D, ch.server_id), 'voice_state', { channel_id: ch.id, server_id: ch.server_id, user: brief(me), muted: false, deaf: false });
  return json({ participants: list.filter((p) => p.user.id !== me.id), ice: await iceServers(env) });
}
async function leaveVoiceRoute(x) {
  await leaveVoice(x.env, x.D, x.me.id);
  return json({ ok: true });
}
async function voiceState(x) {
  const { D, me, env } = x;
  const b = await x.body();
  const cur = await D.first('SELECT * FROM voice_states WHERE user_id=?', me.id);
  if (!cur) bad('You are not in a voice channel!');
  const muted = b.muted === undefined ? cur.muted : b.muted ? 1 : 0;
  const deaf = b.deaf === undefined ? cur.deaf : b.deaf ? 1 : 0;
  await D.run('UPDATE voice_states SET muted=?, deaf=? WHERE user_id=?', muted, deaf, me.id);
  await publish(env, await serverMembers(D, cur.server_id), 'voice_state', { channel_id: cur.channel_id, server_id: cur.server_id, user: brief(me), muted: !!muted, deaf: !!deaf });
  return json({ ok: true });
}
async function voiceSignal(x) {
  const { D, me, env } = x;
  const b = await x.body(64 * 1024);
  const to = Number(b.to);
  const a = await D.first('SELECT channel_id FROM voice_states WHERE user_id=?', me.id);
  const t = await D.first('SELECT channel_id FROM voice_states WHERE user_id=?', to);
  if (!a || !t || a.channel_id !== t.channel_id) bad('That person is not in your call!', 403);
  await rate(D, 'vs:' + me.id, 600, 60);
  if (!b.data || typeof b.data !== 'object') bad('Nothing to send!');
  await publish(env, [to], 'voice_signal', { from: me.id, data: b.data });
  return json({ ok: true });
}
async function voiceKick(x, m) {
  const { D, me, env } = x;
  const uid = Number(m[1]);
  const cur = await D.first('SELECT * FROM voice_states WHERE user_id=?', uid);
  if (!cur) bad('That person is not in a voice channel!', 404);
  const st = await standing(D, cur.server_id, me.id);
  need(st, P.MUTE_MEMBERS, 'You cannot disconnect people!');
  const target = await standing(D, cur.server_id, uid);
  if (target && (target.owner || (!st.owner && target.top >= st.top))) bad('You cannot disconnect that person!', 403);
  await leaveVoice(env, D, uid);
  await publish(env, [uid], 'voice_kicked', {});
  await audit(D, cur.server_id, me.id, 'voice_kick', String(uid));
  return json({ ok: true });
}

// ---------- threads ----------
async function makeThread(x, m) {
  const { D, me, env } = x;
  const msg = await D.first('SELECT * FROM messages WHERE id=?', Number(m[1]));
  if (!msg || msg.kind === 'system') bad('No such message!', 404);
  const { ch, st, dm } = await channelFor(D, me.id, msg.channel_id);
  if (dm) bad('Threads live in servers!');
  if (['thread', 'voice', 'forum', 'gallery', 'whiteboard'].includes(ch.type)) bad('You cannot start a thread here!');
  need(st, P.SEND, 'You cannot start threads here!');
  if (await D.first('SELECT 1 AS x FROM channels WHERE starter_id=?', msg.id)) bad('This message already has a thread!', 409);
  const b = await x.body();
  const name = cleanName(b.name || msg.content.slice(0, 50) || 'Thread', 60) || 'Thread';
  await rate(D, 'thr:' + me.id, 10, 600);
  const row = await D.first("INSERT INTO channels(server_id,type,name,category,position,roles,users,parent_id,starter_id,owner_id,created) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING *", ch.server_id, 'thread', name, '', 0, ch.roles, ch.users || null, ch.id, msg.id, me.id, Date.now());
  await audit(D, ch.server_id, me.id, 'thread_create', name);
  await publish(env, await viewers(D, row), 'channel_create', { channel: channelOut(row) });
  return json({ channel: channelOut(row) });
}

// ---------- polls ----------
async function createPoll(x, m) {
  const { D, me, env } = x;
  const { ch, st, dm } = await channelFor(D, me.id, Number(m[1]));
  if (['voice', 'forum', 'gallery', 'whiteboard'].includes(ch.type)) bad('This kind of channel has no chat!');
  if (!dm) need(st, P.SEND, 'You cannot send messages here!');
  await rate(D, 'poll:' + me.id, 10, 600);
  const b = await x.body();
  const q = cleanName(b.question, 200);
  const kind = ['choice', 'yesno', 'stars'].includes(b.kind) ? b.kind : 'choice', stars = Math.max(3, Math.min(10, Math.round(Number(b.stars)) || 5));
  const opts = kind === 'yesno' ? ['Yes', 'No'] : kind === 'stars' ? [] : (Array.isArray(b.options) ? b.options : []).map((o) => cleanName(o, 80)).filter(Boolean).slice(0, 10);
  if (!q) bad('Ask a question first!');
  if (kind === 'choice' && opts.length < 2) bad('A poll needs at least 2 answers!');
  const hours = Math.max(0, Math.min(24 * 14, Number(b.hours) || 0));
  const row = await D.first("INSERT INTO messages(channel_id, author_id, content, created, kind) VALUES(?,?,?,?, 'poll') RETURNING *", ch.id, me.id, q, Date.now());
  await D.run('INSERT INTO polls(message_id,question,multi,ends,kind,stars) VALUES(?,?,?,?,?,?)', row.id, q, kind === 'choice' && b.multi ? 1 : 0, hours ? Date.now() + hours * 3600000 : 0, kind, stars);
  for (let i = 0; i < opts.length; i++) await D.run('INSERT INTO poll_options(message_id,idx,label) VALUES(?,?,?)', row.id, i, opts[i]);
  await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, ch.id);
  const [out] = await hydrate(D, [row], me.id);
  await publish(env, await viewers(D, ch), 'message_create', { message: out, channel_id: ch.id, server_id: ch.server_id, mention_targets: [] });
  return json({ message: out });
}
async function votePoll(x, m) {
  const { D, me, env } = x;
  const msg = await D.first("SELECT * FROM messages WHERE id=? AND kind='poll'", Number(m[1]));
  if (!msg) bad('No such poll!', 404);
  const { ch } = await channelFor(D, me.id, msg.channel_id);
  const p = await D.first('SELECT * FROM polls WHERE message_id=?', msg.id);
  if (p.ends && p.ends < Date.now()) bad('This poll has ended!');
  const body = await x.body(), kind = p.kind || 'choice', idx = Number(body.idx);
  if (body.clear) await D.run('DELETE FROM poll_votes WHERE message_id=? AND user_id=?', msg.id, me.id);   // "change my vote": take it back first
  else if (kind === 'stars') {
    if (!Number.isInteger(idx) || idx < 1 || idx > (p.stars || 5)) bad('That is not a star rating!');
    await D.run('DELETE FROM poll_votes WHERE message_id=? AND user_id=?', msg.id, me.id);
    await D.run('INSERT INTO poll_votes(message_id,user_id,idx) VALUES(?,?,?)', msg.id, me.id, idx);
  } else {
    if (!(await D.first('SELECT 1 AS x FROM poll_options WHERE message_id=? AND idx=?', msg.id, idx))) bad('No such answer!');
    const had = await D.first('SELECT 1 AS x FROM poll_votes WHERE message_id=? AND user_id=? AND idx=?', msg.id, me.id, idx);
    if (kind === 'yesno') { await D.run('DELETE FROM poll_votes WHERE message_id=? AND user_id=?', msg.id, me.id); await D.run('INSERT INTO poll_votes(message_id,user_id,idx) VALUES(?,?,?)', msg.id, me.id, idx); }
    else if (had) await D.run('DELETE FROM poll_votes WHERE message_id=? AND user_id=? AND idx=?', msg.id, me.id, idx);
    else {
      if (!p.multi) await D.run('DELETE FROM poll_votes WHERE message_id=? AND user_id=?', msg.id, me.id);
      await D.run('INSERT INTO poll_votes(message_id,user_id,idx) VALUES(?,?,?)', msg.id, me.id, idx);
    }
  }
  // everyone sees the new counts; "me" is filled in for each person from their own copy of the message
  const [out] = await hydrate(D, [msg], me.id);
  await publish(env, await viewers(D, ch), 'poll_update', { message_id: msg.id, channel_id: ch.id, poll: out.poll, by: me.id });
  return json({ message: out });
}

// who voted and what they chose (for the Summary page of a poll)
async function pollVoters(x, m) {
  const { D, me } = x;
  const msg = await D.first("SELECT * FROM messages WHERE id=? AND kind='poll'", Number(m[1]));
  if (!msg) bad('No such poll!', 404);
  await channelFor(D, me.id, msg.channel_id);
  const rows = await D.all('SELECT user_id, idx FROM poll_votes WHERE message_id=? ORDER BY rowid LIMIT 2000', msg.id);
  const by = new Map();
  for (const r of rows) (by.get(r.user_id) || by.set(r.user_id, []).get(r.user_id)).push(r.idx);
  const users = await usersById(D, [...by.keys()]);
  return json({ voters: [...by.entries()].map(([id, idx]) => ({ user: brief(users.get(id) || { id }), idx })) });
}

// ---------- webhooks: an address anyone can post to ----------
async function createWebhook(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (!ch.server_id || ['voice', 'forum', 'gallery', 'whiteboard'].includes(ch.type)) bad('Webhooks post to text channels!');
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can make webhooks!');
  if ((await D.first('SELECT COUNT(*) AS n FROM webhooks WHERE server_id=?', ch.server_id)).n >= 20) bad('A server can have up to 20 webhooks!');
  const b = await x.body();
  const name = cleanName(b.name || 'Webhook', 32) || 'Webhook';
  const bot = await D.first("INSERT INTO users(username, display, pw, color, created, bot) VALUES(?,?,?,?,?,1) RETURNING id", 'wh-' + hex(crypto.getRandomValues(new Uint8Array(6))), name, '!', '#5865f2', Date.now());
  const token = hex(crypto.getRandomValues(new Uint8Array(24)));
  const row = await D.first('INSERT INTO webhooks(server_id,channel_id,name,token,bot_user_id,creator_id,created) VALUES(?,?,?,?,?,?,?) RETURNING id', ch.server_id, ch.id, name, token, bot.id, me.id, Date.now());
  await D.run('INSERT INTO members(server_id,user_id,joined) VALUES(?,?,?)', ch.server_id, bot.id, Date.now());
  await audit(D, ch.server_id, me.id, 'webhook_create', name);
  void env;
  return json({ id: row.id, name, url: new URL(x.req.url).origin + '/api/webhooks/' + row.id + '/' + token });
}
async function listWebhooks(x, m) {
  const { D, me } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can see webhooks!');
  const rows = await D.all('SELECT id, name, token, created FROM webhooks WHERE channel_id=?', ch.id);
  const origin = new URL(x.req.url).origin;
  return json({ webhooks: rows.map((r) => ({ id: r.id, name: r.name, created: r.created, url: origin + '/api/webhooks/' + r.id + '/' + r.token })) });
}
async function deleteWebhook(x, m) {
  const { D, me, env } = x;
  const w = await D.first('SELECT * FROM webhooks WHERE id=?', Number(m[1]));
  if (!w) bad('No such webhook!', 404);
  const st = await standing(D, w.server_id, me.id);
  need(st, P.MANAGE_SERVER, 'You cannot remove webhooks!');
  await D.batch([D.stmt('DELETE FROM webhooks WHERE id=?', w.id), D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', w.server_id, w.bot_user_id)]);
  await publish(env, await serverMembers(D, w.server_id), 'member_remove', { server_id: w.server_id, user_id: w.bot_user_id });
  return json({ ok: true });
}
async function runWebhook(x, m) {
  const { D, env, req } = x;
  const w = await D.first('SELECT * FROM webhooks WHERE id=?', Number(m[1]));
  if (!w || w.token !== m[2]) bad('That webhook does not exist!', 404);
  await rate(D, 'wh:' + w.id, 30, 60);
  const b = await readJson(req, 32 * 1024);
  const content = clean(b.content, 2000).trim();
  if (!content) bad('Send {"content": "your message"}!');
  const ch = await D.first('SELECT * FROM channels WHERE id=?', w.channel_id);
  if (!ch) bad('The channel is gone!', 410);
  const row = await D.first('INSERT INTO messages(channel_id, author_id, content, created) VALUES(?,?,?,?) RETURNING *', ch.id, w.bot_user_id, content, Date.now());
  await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, ch.id);
  const [out] = await hydrate(D, [row], 0);
  await publish(env, await viewers(D, ch), 'message_create', { message: out, channel_id: ch.id, server_id: ch.server_id, mention_targets: [] });
  return json({ ok: true, id: row.id });
}

export const routes3 = [
  ['POST', /^\/api\/voice\/(\d+)\/join$/, joinVoice],
  ['POST', /^\/api\/voice\/leave$/, leaveVoiceRoute],
  ['PATCH', /^\/api\/voice\/state$/, voiceState],
  ['POST', /^\/api\/voice\/signal$/, voiceSignal],
  ['DELETE', /^\/api\/voice\/members\/(\d+)$/, voiceKick],
  ['POST', /^\/api\/messages\/(\d+)\/thread$/, makeThread],
  ['POST', /^\/api\/channels\/(\d+)\/polls$/, createPoll],
  ['PUT', /^\/api\/polls\/(\d+)\/vote$/, votePoll],
  ['GET', /^\/api\/polls\/(\d+)\/votes$/, pollVoters],
  ['POST', /^\/api\/channels\/(\d+)\/webhooks$/, createWebhook],
  ['GET', /^\/api\/channels\/(\d+)\/webhooks$/, listWebhooks],
  ['DELETE', /^\/api\/webhooks\/(\d+)$/, deleteWebhook],
  ['POST', /^\/api\/webhooks\/(\d+)\/([a-f0-9]{48})$/, runWebhook, { public: true, noOrigin: true }],
];
void can;
