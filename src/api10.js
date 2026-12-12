// Phosphor API, part 10: profile badges. The site admins (the ADMINS list) give badges to people and take them back;
// everybody sees them next to names. The accounts in the ADMINS list always wear the Site Admin badge.

import { bad, json, clean, standing, rate, SM, smCan } from './lib.js';
import { publish } from './core.js';

import { BADGES } from './badge-ids.js';   // 193 badges, made in Phosphor-Badges (Unlicense / CC0)
export { BADGES };
const adminNames = (env) => (env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

// { userId: ['verified', ...] } for everybody who wears at least one badge
export async function badgeMap(D, env) {
  const out = {};
  for (const r of await D.all('SELECT user_id, badge FROM user_badges ORDER BY created LIMIT 5000')) (out[r.user_id] ||= []).push(r.badge);
  const names = adminNames(env);
  if (names.length) {
    for (const u of await D.all(`SELECT id FROM users WHERE lower(username) IN (${names.map(() => '?').join(',')})`, ...names)) {
      const list = (out[u.id] ||= []);
      if (!list.includes('admin')) list.unshift('admin');
    }
  }
  return out;
}

async function setBadge(x, m) {
  const { D, env, me } = x;
  if (!smCan(D, SM.BADGES)) bad('You need the site mod power "Give and take badges" for that!', 403);
  const id = Number(m[1]);
  const u = await D.first('SELECT id, username FROM users WHERE id=?', id);
  if (!u) bad('No such person!', 404);
  const b = await x.body();
  const badge = clean(b.badge, 20);
  if (!BADGES.includes(badge)) bad('Unknown badge!');
  if (b.on) await D.run('INSERT INTO user_badges(user_id,badge,given_by,created) VALUES(?,?,?,?) ON CONFLICT(user_id,badge) DO NOTHING', id, badge, me.id, Date.now());
  else await D.run('DELETE FROM user_badges WHERE user_id=? AND badge=?', id, badge);
  await D.run("INSERT INTO admin_log(admin_id,action,target,detail,created) VALUES(?,?,?,?,?)", me.id, b.on ? 'badge_give' : 'badge_take', '@' + u.username, badge, Date.now()).catch(() => {});
  const map = await badgeMap(D, env);
  const everyone = (await D.all('SELECT id FROM users WHERE suspended=0 LIMIT 5000')).map((r) => r.id);
  await publish(env, everyone, 'badges_update', { user_id: id, badges: map[id] || [] });
  return json({ badges: map[id] || [] });
}

// mark every channel (and thread, forum post...) of one server as read, which also clears its pings
async function ackServer(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  if (!(await standing(D, sid, me.id))) bad('You are not in that server!', 403);
  await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) SELECT ?, id, COALESCE(last_message, 0), 0 FROM channels WHERE server_id=? ON CONFLICT(user_id,channel_id) DO UPDATE SET last_id=MAX(last_id, excluded.last_id), mentions=0', me.id, sid);
  return json({ ok: true });
}
// the same for every server you are in
async function ackAllServers(x) {
  const { D, me } = x;
  await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) SELECT ?, c.id, COALESCE(c.last_message, 0), 0 FROM channels c JOIN members mb ON mb.server_id=c.server_id WHERE mb.user_id=? ON CONFLICT(user_id,channel_id) DO UPDATE SET last_id=MAX(last_id, excluded.last_id), mentions=0', me.id, me.id);
  return json({ ok: true });
}

// Pictures and short clips from the big GIF sites (KLIPY, GIPHY, Tenor) are shown inside messages. They go through Phosphor's own server, so the site never
// sees who is looking and the page can keep its strict "only our own pictures" rule. Only these hosts and only picture or video files are ever fetched.
const EMBED_HOSTS = /^(?:[a-z0-9-]+\.)*(?:klipy\.com|giphy\.com|tenor\.com)$/i;
const EMBED_MAX = 12 * 1024 * 1024;
async function embedFile(x) {
  const { D, me, url } = x;
  await rate(D, 'embed:' + me.id, 120, 60);
  let u;
  try { u = new URL(String(url.searchParams.get('u') || '')); } catch (e) { bad('That is not a web address!'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !EMBED_HOSTS.test(u.hostname)) bad('Only KLIPY, GIPHY and Tenor pictures can be shown!', 403);
  if (!/\.(gif|webp|png|jpe?g|mp4|webm)$/i.test(u.pathname)) bad('Only pictures and short clips can be shown!', 415);
  let r;
  try { r = await fetch(u.toString(), { headers: { accept: 'image/*,video/*', 'user-agent': 'Phosphor-embed/1.0' }, redirect: 'manual', cf: { cacheTtl: 86400, cacheEverything: true } }); } catch (e) { bad('That picture could not be loaded!', 502); }
  if (!r.ok) bad('That picture could not be loaded!', 502);
  const ct = r.headers.get('content-type') || '';
  if (!/^(image|video)\//i.test(ct) || /svg/i.test(ct)) bad('That is not a picture or a clip!', 415);
  if (Number(r.headers.get('content-length') || 0) > EMBED_MAX) bad('That file is too big to show!', 413);
  return new Response(r.body, { headers: { 'content-type': ct, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
}

export const routes10 = [
  ['GET', /^\/api\/embed$/, embedFile],
  ['POST', /^\/api\/servers\/(\d+)\/ack$/, ackServer],
  ['POST', /^\/api\/servers\/ack-all$/, ackAllServers],
  ['POST', /^\/api\/admin\/users\/(\d+)\/badges$/, setBadge],
];
