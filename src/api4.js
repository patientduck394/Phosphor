// Phosphor API, part 4: private notes about people, saved messages, server events and AutoMod.

import { bad, json, clean, cleanName, rate, standing, need, can, P } from './lib.js';
import { publish, hydrate, serverMembers, audit } from './core.js';

// ---------- private notes (only you can see what you write about someone) ----------
async function putNote(x, m) {
  const { D, me } = x;
  const target = Number(m[1]);
  const b = await x.body();
  const note = clean(b.note, 300);
  if (!(await D.first('SELECT 1 AS x FROM users WHERE id=?', target))) bad('Nobody has that id!', 404);
  if (!note.trim()) await D.run('DELETE FROM user_notes WHERE user_id=? AND target_id=?', me.id, target);
  else await D.run('INSERT INTO user_notes(user_id,target_id,note) VALUES(?,?,?) ON CONFLICT(user_id,target_id) DO UPDATE SET note=excluded.note', me.id, target, note);
  return json({ ok: true });
}

// ---------- saved messages (your own bookmarks) ----------
async function listSaved(x) {
  const { D, me } = x;
  const rows = await D.all('SELECT m.*, s.created AS saved_at FROM saved s JOIN messages m ON m.id=s.message_id WHERE s.user_id=? ORDER BY s.created DESC LIMIT 100', me.id);
  // only messages from places you can still see
  const seen = [];
  const where = new Map();
  for (const r of rows) {
    const ch = await x.D.first('SELECT id, server_id, name, type FROM channels WHERE id=?', r.channel_id);
    if (!ch) continue;
    if (ch.server_id) {
      if (!(await standing(D, ch.server_id, me.id))) continue;
    } else if (!(await D.first('SELECT 1 AS x FROM dm_members WHERE channel_id=? AND user_id=?', ch.id, me.id))) continue;
    seen.push(r);
    where.set(r.id, ch);
  }
  const msgs = await hydrate(D, seen, me.id);
  return json({ saved: msgs.map((mm) => ({ ...mm, saved_at: seen.find((r) => r.id === mm.id).saved_at, channel_name: where.get(mm.id).name, server_id: where.get(mm.id).server_id })) });
}
async function saveMessage(x, m) {
  const { D, me } = x;
  const id = Number(m[1]);
  const msg = await D.first('SELECT id, channel_id FROM messages WHERE id=?', id);
  if (!msg) bad('No such message!', 404);
  const ch = await D.first('SELECT server_id FROM channels WHERE id=?', msg.channel_id);
  if (ch.server_id ? !(await standing(D, ch.server_id, me.id)) : !(await D.first('SELECT 1 AS x FROM dm_members WHERE channel_id=? AND user_id=?', msg.channel_id, me.id))) bad('You cannot see that message!', 403);
  const n = (await D.first('SELECT COUNT(*) AS n FROM saved WHERE user_id=?', me.id)).n;
  if (n >= 200) bad('You can save up to 200 messages!');
  await D.run('INSERT OR IGNORE INTO saved(user_id,message_id,created) VALUES(?,?,?)', me.id, id, Date.now());
  return json({ ok: true });
}
async function unsaveMessage(x, m) {
  await x.D.run('DELETE FROM saved WHERE user_id=? AND message_id=?', x.me.id, Number(m[1]));
  return json({ ok: true });
}
async function savedIds(x) {
  const rows = await x.D.all('SELECT message_id FROM saved WHERE user_id=?', x.me.id);
  return json({ ids: rows.map((r) => r.message_id) });
}

// ---------- server events ----------
const eventOut = (e, interested, me) => ({ id: e.id, server_id: e.server_id, name: e.name, description: e.description, location: e.location, starts: e.starts, ends: e.ends, creator_id: e.creator_id, interested: interested.count, me: interested.me });
async function interestOf(D, ids, meId) {
  const out = new Map(ids.map((id) => [id, { count: 0, me: false }]));
  if (!ids.length) return out;
  const rows = await D.all(`SELECT event_id, user_id FROM event_interest WHERE event_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  for (const r of rows) {
    const o = out.get(r.event_id);
    o.count++;
    if (r.user_id === meId) o.me = true;
  }
  return out;
}
async function listEvents(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  if (!(await standing(D, sid, me.id))) bad('You are not in this server!', 403);
  // events that ended more than a day ago are tidied away
  await D.run('DELETE FROM events WHERE server_id=? AND COALESCE(NULLIF(ends,0), starts) < ?', sid, Date.now() - 864e5);
  const rows = await D.all('SELECT * FROM events WHERE server_id=? ORDER BY starts', sid);
  const im = await interestOf(D, rows.map((r) => r.id), me.id);
  return json({ events: rows.map((r) => eventOut(r, im.get(r.id), me.id)) });
}
function eventFields(b) {
  const name = cleanName(b.name, 80);
  if (name.length < 2) bad('Give the event a name!');
  const starts = Number(b.starts);
  if (!Number.isFinite(starts) || starts < Date.now() - 6e4) bad('Pick a start time in the future!');
  if (starts > Date.now() + 365 * 864e5) bad('Events can be planned up to a year ahead!');
  const ends = b.ends ? Number(b.ends) : 0;
  if (ends && (!Number.isFinite(ends) || ends <= starts)) bad('The end must come after the start!');
  return { name, starts, ends, description: clean(b.description, 500), location: clean(b.location, 100) };
}
async function createEvent(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_SERVER, 'You need to be able to manage the server to plan events!');
  await rate(D, 'ev:' + me.id, 10, 3600);
  const f = eventFields(await x.body());
  if ((await D.first('SELECT COUNT(*) AS n FROM events WHERE server_id=?', sid)).n >= 50) bad('A server can have up to 50 events at a time!');
  const row = await D.first('INSERT INTO events(server_id,name,description,location,starts,ends,creator_id,created) VALUES(?,?,?,?,?,?,?,?) RETURNING *', sid, f.name, f.description, f.location, f.starts, f.ends, me.id, Date.now());
  await audit(D, sid, me.id, 'event_create', f.name);
  const ev = eventOut(row, { count: 0, me: false }, me.id);
  await publish(env, await serverMembers(D, sid), 'event_update', { event: ev });
  return json({ event: ev });
}
async function patchEvent(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM events WHERE id=?', Number(m[1]));
  if (!row) bad('No such event!', 404);
  need(await standing(D, row.server_id, me.id), P.MANAGE_SERVER, 'You need to be able to manage the server to change events!');
  const f = eventFields({ ...row, ...(await x.body()) });
  await D.run('UPDATE events SET name=?, description=?, location=?, starts=?, ends=? WHERE id=?', f.name, f.description, f.location, f.starts, f.ends, row.id);
  const now = await D.first('SELECT * FROM events WHERE id=?', row.id);
  const im = await interestOf(D, [row.id], me.id);
  const ev = eventOut(now, im.get(row.id), me.id);
  await publish(env, await serverMembers(D, row.server_id), 'event_update', { event: { ...ev, me: undefined } });
  return json({ event: ev });
}
async function deleteEvent(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM events WHERE id=?', Number(m[1]));
  if (!row) bad('No such event!', 404);
  need(await standing(D, row.server_id, me.id), P.MANAGE_SERVER, 'You need to be able to manage the server to remove events!');
  await D.batch([D.stmt('DELETE FROM event_interest WHERE event_id=?', row.id), D.stmt('DELETE FROM events WHERE id=?', row.id)]);
  await audit(D, row.server_id, me.id, 'event_delete', row.name);
  await publish(env, await serverMembers(D, row.server_id), 'event_delete', { event_id: row.id, server_id: row.server_id });
  return json({ ok: true });
}
async function interest(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM events WHERE id=?', Number(m[1]));
  if (!row) bad('No such event!', 404);
  if (!(await standing(D, row.server_id, me.id))) bad('You are not in this server!', 403);
  if (x.req.method === 'PUT') await D.run('INSERT OR IGNORE INTO event_interest(event_id,user_id) VALUES(?,?)', row.id, me.id);
  else await D.run('DELETE FROM event_interest WHERE event_id=? AND user_id=?', row.id, me.id);
  const n = (await D.first('SELECT COUNT(*) AS n FROM event_interest WHERE event_id=?', row.id)).n;
  await publish(env, await serverMembers(D, row.server_id), 'event_interest', { event_id: row.id, server_id: row.server_id, interested: n });
  return json({ interested: n, me: x.req.method === 'PUT' });
}

// ---------- AutoMod: words that are not allowed in messages (moderators are not held back) ----------
async function getAutomod(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_SERVER, 'You need to be able to manage the server!');
  const s = await D.first('SELECT automod FROM servers WHERE id=?', sid);
  let am = { on: false, words: [] };
  try {
    if (s && s.automod) am = JSON.parse(s.automod);
  } catch (e) { /* keep the empty list */ }
  return json({ automod: { on: !!am.on, words: Array.isArray(am.words) ? am.words : [] } });
}
async function putAutomod(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  need(await standing(D, sid, me.id), P.MANAGE_SERVER, 'You need to be able to manage the server!');
  const b = await x.body();
  const words = [...new Set((Array.isArray(b.words) ? b.words : []).map((w) => clean(String(w), 32).trim().toLowerCase()).filter(Boolean))].slice(0, 100);
  await D.run('UPDATE servers SET automod=? WHERE id=?', JSON.stringify({ on: !!b.on, words }), sid);
  await audit(D, sid, me.id, 'automod_update', (b.on ? 'on' : 'off') + ', ' + words.length + ' words');
  return json({ automod: { on: !!b.on, words } });
}

export const routes4 = [
  ['PUT', /^\/api\/notes\/(\d+)$/, putNote],
  ['GET', /^\/api\/saved$/, listSaved],
  ['GET', /^\/api\/saved\/ids$/, savedIds],
  ['PUT', /^\/api\/saved\/(\d+)$/, saveMessage],
  ['DELETE', /^\/api\/saved\/(\d+)$/, unsaveMessage],
  ['GET', /^\/api\/servers\/(\d+)\/events$/, listEvents],
  ['POST', /^\/api\/servers\/(\d+)\/events$/, createEvent],
  ['PATCH', /^\/api\/events\/(\d+)$/, patchEvent],
  ['DELETE', /^\/api\/events\/(\d+)$/, deleteEvent],
  ['PUT', /^\/api\/events\/(\d+)\/interest$/, interest],
  ['DELETE', /^\/api\/events\/(\d+)\/interest$/, interest],
  ['GET', /^\/api\/servers\/(\d+)\/automod$/, getAutomod],
  ['PUT', /^\/api\/servers\/(\d+)\/automod$/, putAutomod],
];
