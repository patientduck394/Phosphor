// Phosphor API, part 16: bans. A ban is a suspension that cannot be undone by signing up again.
// Every device that signs in or opens Phosphor leaves two marks for its account: a device mark (a random id kept in a long-lived cookie) and a network mark
// (a fingerprint of the IP address, not the address itself). Banning someone copies their marks into a ban list, and sign-ups from a marked device, or from a marked
// network (for 30 days, since networks are shared), are refused. Admins can see who else used the same device, and can lift a ban at any time.

import { bad, json, clean, sha256, SM, smCan } from './lib.js';
import { adminNote } from './api7.js';

const adminNames = (env) => (env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const NET_DAYS = 30;
const DEVICE_COOKIE = /(?:^|;\s*)pdev=([a-f0-9]{32})(?:;|$)/;

// what this request is: its device id (from the cookie, or a new one) and a fingerprint of its network
export function whoIs(req) {
  const m = DEVICE_COOKIE.exec(req.headers.get('cookie') || '');
  const dev = m ? m[1] : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { dev, isNew: !m, ip: req.headers.get('cf-connecting-ip') || 'x' };
}
export const deviceCookie = (req, dev) => `pdev=${dev}; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000` + (new URL(req.url).protocol === 'https:' ? '; Secure' : '');
async function marksOf(x) { return [['device', x.who.dev], ['ip', await sha256('phosphor-net:' + x.who.ip)]]; }

// remember that this account used this device and network
export async function recordMarks(x, userId) {
  if (!x.who) return;
  const now = Date.now();
  for (const [kind, value] of await marksOf(x)) await x.D.run('INSERT INTO user_marks(user_id,kind,value,seen) VALUES(?,?,?,?) ON CONFLICT(user_id,kind,value) DO UPDATE SET seen=excluded.seen', userId, kind, value, now);
}
// refuse a sign-up from a banned device or network
export async function refuseIfBanned(x) {
  const now = Date.now();
  for (const [kind, value] of await marksOf(x)) {
    const hit = await x.D.first('SELECT 1 AS x FROM site_ban_marks WHERE kind=? AND value=? AND (expires IS NULL OR expires>?) LIMIT 1', kind, value, now);
    if (hit) bad('You cannot make an account here: this device or network was banned from Phosphor.', 403);
  }
}

function needAdmin(x) { if (!smCan(x.D, SM.BAN)) bad('You need the site mod power "Ban accounts" for that!', 403); }

async function ban(x, m) {
  needAdmin(x);
  const { D, env, me } = x, id = Number(m[1]);
  const u = await D.first('SELECT id, username, banned FROM users WHERE id=?', id);
  if (!u) bad('No such person!', 404);
  if (id === me.id || adminNames(env).includes(u.username.toLowerCase())) bad('You cannot ban an admin!', 403);
  if (!D.siteAdmin && ((env.MODS || '').split(',').map((s) => s.trim().toLowerCase()).includes(u.username.toLowerCase()) || (await D.first('SELECT 1 AS x FROM site_mods WHERE user_id=?', id)))) bad('Only a site admin can ban a site mod!', 403);
  const b = await x.body(), on = !!b.banned, reason = clean(b.reason, 200).trim();
  if (on) {
    if (reason.length < 3) bad('Write the reason for the ban (at least 3 letters)!');
    const bn = await D.first('INSERT INTO site_bans(user_id,username,reason,by_id,created) VALUES(?,?,?,?,?) RETURNING id', id, u.username, reason, me.id, Date.now());
    const marks = await D.all('SELECT kind, value FROM user_marks WHERE user_id=?', id);
    for (const mk of marks) await D.run('INSERT OR IGNORE INTO site_ban_marks(kind,value,ban_id,expires) VALUES(?,?,?,?)', mk.kind, mk.value, bn.id, mk.kind === 'ip' ? Date.now() + NET_DAYS * 864e5 : null);
    await D.run('UPDATE users SET banned=1, suspended=1, suspend_reason=? WHERE id=?', 'Banned: ' + reason, id);
    await D.run('DELETE FROM sessions WHERE user_id=?', id);
    try { await env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/kick', { method: 'POST', body: JSON.stringify({ uid: id }) }); } catch (e) { /* they will be signed out on their next request */ }
    // servers the banned person owned now belong to the admin who banned them
    const owned = await D.all('SELECT id, name FROM servers WHERE owner_id=?', id);
    for (const sv of owned) {
      await D.run('UPDATE servers SET owner_id=? WHERE id=?', me.id, sv.id);
      await D.run('INSERT OR IGNORE INTO members(server_id,user_id,joined) VALUES(?,?,?)', sv.id, me.id, Date.now());
    }
    const alts = await alike(D, id);
    await adminNote(D, me.id, 'ban', '@' + u.username, reason + (owned.length ? ' (took over ' + owned.length + ' server' + (owned.length === 1 ? '' : 's') + ')' : ''));
    return json({ ok: true, marks: marks.length, alts, owned: owned.map((q) => q.name) });
  }
  await D.run('DELETE FROM site_ban_marks WHERE ban_id IN (SELECT id FROM site_bans WHERE user_id=?)', id);
  await D.run('DELETE FROM site_bans WHERE user_id=?', id);
  await D.run("UPDATE users SET banned=0, suspended=0, suspend_reason='' WHERE id=?", id);
  await adminNote(D, me.id, 'unban', '@' + u.username, '');
  return json({ ok: true });
}
// other accounts that used one of this person's devices
async function alike(D, id) {
  return await D.all("SELECT DISTINCT u.id, u.username, u.banned FROM user_marks a JOIN user_marks b ON a.kind='device' AND b.kind='device' AND a.value=b.value AND b.user_id!=a.user_id JOIN users u ON u.id=b.user_id WHERE a.user_id=? LIMIT 20", id);
}
async function list(x) {
  needAdmin(x);
  const rows = await x.D.all('SELECT b.id, b.user_id, b.username, b.reason, b.created, a.username AS by FROM site_bans b LEFT JOIN users a ON a.id=b.by_id ORDER BY b.created DESC LIMIT 200');
  return json({ bans: rows });
}
async function alts(x, m) { needAdmin(x); return json({ alts: await alike(x.D, Number(m[1])) }); }

export const routes16 = [
  ['POST', /^\/api\/admin\/users\/(\d+)\/ban$/, ban],
  ['GET', /^\/api\/admin\/users\/(\d+)\/alts$/, alts],
  ['GET', /^\/api\/admin\/bans$/, list],
];
