// Shared helpers for the Phosphor Worker: answers, database, passwords, sessions, permissions, pictures and files.

export const enc = new TextEncoder();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
export const sha256 = async (data) => hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));

export class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}
export const bad = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

// ---------- database ----------
export const db = (env) => ({
  first: (sql, ...p) => env.DB.prepare(sql).bind(...p).first(),
  all: async (sql, ...p) => (await env.DB.prepare(sql).bind(...p).all()).results,
  run: (sql, ...p) => env.DB.prepare(sql).bind(...p).run(),
  stmt: (sql, ...p) => env.DB.prepare(sql).bind(...p),
  batch: async (list) => {
    for (let i = 0; i < list.length; i += 40) await env.DB.batch(list.slice(i, i + 40));
  },
});
export const inList = (n) => Array.from({ length: n }, () => '?').join(',');

export async function rate(D, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const w = Math.floor(now / windowSec) * windowSec;
  const r = await D.first('INSERT INTO hits(key,window,n) VALUES(?,?,1) ON CONFLICT(key,window) DO UPDATE SET n=n+1 RETURNING n', key, w);
  if (r.n > limit) bad('Whoa, that is a lot! Wait a moment and try again!', 429);
  if (Math.random() < 0.02) await D.run('DELETE FROM hits WHERE window < ?', now - 86400);
}

// ---------- passwords and sessions ----------
async function hashPw(pw, saltHex) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return hex(salt) + ':' + hex(bits);
}
export { hashPw };
export async function checkPw(pw, stored) {
  const got = await hashPw(pw, stored.split(':')[0]);
  let diff = got.length ^ stored.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ (stored.charCodeAt(i) || 0);
  return diff === 0;
}
export async function newSession(D, userId, ua) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await D.run('INSERT INTO sessions(hash,user_id,created,expires,ua) VALUES(?,?,?,?,?)', await sha256(token), userId, now, now + 30 * 864e5, (ua || '').slice(0, 120));
  return token;
}
export async function authUser(D, req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.get('cookie') || '');
  if (!m) return null;
  const row = await D.first('SELECT u.id, u.username, u.display, u.color, u.avatar, u.suspended FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND (s.expires IS NULL OR s.expires>?)', await sha256(m[1]), Date.now());
  if (!row || row.suspended) return null;
  return { ...row, sid: m[1] };
}
export const cookie = (req, token, maxAge) => `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` + (new URL(req.url).protocol === 'https:' ? '; Secure' : '');

export async function readJson(req, limit = 256 * 1024) {
  const text = await req.text();
  if (text.length > limit) bad('That is too big to send at once!', 413);
  try {
    const v = JSON.parse(text || '{}');
    if (!v || typeof v !== 'object') bad('Send a JSON object!');
    return v;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    bad('That was not valid JSON!');
  }
}

// ---------- text checks ----------
export const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
export const cleanName = (s, max = 32) => clean(s, max).replace(/\s+/g, ' ').trim();
export const isColor = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
// A role style: how the role's name is drawn. m is "solid", "gradient", "holo" or "glossy" (the Reflection Shine pill), c1 and c2 are colors, a = animated, g = glow. Returns the text to store ('' for none).
// more role styles: each takes a color (aurora, ocean and fire also a second one)
export const FX_MODES = ['neon', 'aurora', 'fire', 'ocean', 'metal', 'glitch', 'sparkle', 'pulse', 'outline', 'retro'];
export function cleanStyle(s) {
  if (!s || typeof s !== 'object') return '';
  const m = ['solid', 'gradient', 'holo', 'glossy', ...FX_MODES].includes(s.m) ? s.m : 'solid';
  if (m === 'solid' && !s.g) return '';
  const o = { m };
  if (isColor(s.c1)) o.c1 = s.c1.toLowerCase();
  if (isColor(s.c2)) o.c2 = s.c2.toLowerCase();
  if (m === 'gradient' && !(o.c1 && o.c2)) return '';
  if (m === 'glossy' && !o.c1) return '';
  if (FX_MODES.includes(m) && !o.c1) return '';
  if (s.a && m !== 'solid') o.a = 1;
  if (s.g) o.g = 1;
  return JSON.stringify(o);
}
// a role icon is one short emoji (or a couple of characters)
export const cleanIcon = (t) => (typeof t === 'string' && !/^b:/.test(t.trim()) ? [...t.trim()].slice(0, 2).join('') : '');
export const USERNAME = /^[a-zA-Z0-9_.-]{2,32}$/;
export const EMOJI_NAME = /^[a-zA-Z0-9_]{2,32}$/;

// ---------- permissions ----------
export const P = {
  ADMIN: 1 << 0,
  MANAGE_SERVER: 1 << 1,
  MANAGE_CHANNELS: 1 << 2,
  MANAGE_ROLES: 1 << 3,
  MANAGE_MESSAGES: 1 << 4,
  KICK: 1 << 5,
  BAN: 1 << 6,
  MANAGE_EMOJIS: 1 << 7,
  CREATE_INVITE: 1 << 8,
  SEND: 1 << 9,
  ATTACH: 1 << 10,
  REACT: 1 << 11,
  MENTION_EVERYONE: 1 << 12,
  VIEW_AUDIT: 1 << 13,
  MANAGE_NICKS: 1 << 14,
  CHANGE_NICK: 1 << 15,
  TIMEOUT: 1 << 16,
  CONNECT: 1 << 17,
  MUTE_MEMBERS: 1 << 18,
  SPLASH: 1 << 19,
  BYPASS_AUTOMOD: 1 << 20,
};
// what a site mod may do (a bit list the site admins set per mod); site admins can do all of it, plus what only admins do (ban, badges, appoint mods, speak as others...)
export const SM = { REPORTS: 1, MESSAGES: 2, SERVERS: 4, DISCOVER: 8, LOOKUP: 16, LOG: 32, SUSPEND: 64, ADD_MEMBERS: 128, PRETEND_OWNER: 256, SPEAK_AS: 512, EDIT_MESSAGES: 1024, BADGES: 2048, BAN: 4096, DELETE_SERVERS: 8192, ARCHIVES: 16384, EMAILS: 32768 };
export const SM_LIST = [
  [SM.REPORTS, 'Handle reports', 'See every report and close it'],
  [SM.MESSAGES, 'Remove messages', 'Take messages out of any server'],
  [SM.SERVERS, 'Open any server', 'See and run every server, and hide servers from the site'],
  [SM.DISCOVER, 'Remove Discover items', 'Take down shared themes, emojis, stickers and GIFs'],
  [SM.LOOKUP, 'Look people up', 'Search accounts and see their activity'],
  [SM.LOG, 'Read the admin log', 'See what the staff did'],
  [SM.SUSPEND, 'Suspend people', 'Suspend an account for a chosen time, or until it is lifted'],
  [SM.ADD_MEMBERS, 'Add people to servers', 'Put anyone into a server without an invite'],
  [SM.PRETEND_OWNER, 'Add as the owner', 'Make it look like the owner of the server invited them'],
  [SM.SPEAK_AS, 'Send as other people', 'Write a message that belongs to someone else (it is written in the admin log)'],
  [SM.EDIT_MESSAGES, 'Edit other people\'s messages', 'Change what someone else wrote'],
  [SM.BADGES, 'Give and take badges', 'Hand out profile badges and take them back'],
  [SM.BAN, 'Ban accounts', 'Ban an account and its device, see linked accounts'],
  [SM.DELETE_SERVERS, 'Delete any server', 'Delete a server that belongs to someone else'],
  [SM.ARCHIVES, 'Archived accounts', 'See the archive of accounts people closed, restore them or delete them for good'],
  [SM.EMAILS, 'See email addresses', 'Read the email address of an account in the people list'],
];
export const SM_ALL = Object.values(SM).reduce((a, b) => a | b, 0);
export const SM_DEFAULT = SM.REPORTS | SM.MESSAGES | SM.SERVERS | SM.DISCOVER | SM.LOOKUP | SM.LOG;   // what mods could do before the list existed
export const smCan = (D, bit) => D.siteAdmin ? true : D.siteMod ? ((D.modPerms == null ? SM_DEFAULT : D.modPerms) & bit) === bit : false;
export const ALL_PERMS = Object.values(P).reduce((a, b) => a | b, 0);
export const DEFAULT_PERMS = P.SEND | P.ATTACH | P.REACT | P.CREATE_INVITE | P.CHANGE_NICK | P.CONNECT | P.SPLASH;

// everything a person is in a server: their roles, what they may do and how high they rank
// the site admins (the ADMINS list; the Worker marks the request with D.siteAdmin) can open and run any server, as if they owned it: all powers, above every role
const adminStanding = (st, serverId, mod) => (st ? { ...st, owner: true, perms: ALL_PERMS, top: 1e9, siteAdmin: true, siteMod: !!mod } : { owner: true, perms: ALL_PERMS, top: 1e9, roleIds: [], nick: '', timeout: 0, serverId, siteAdmin: true, siteMod: !!mod });
export async function standing(D, serverId, userId) {
  const st = await standingOf(D, serverId, userId);
  const staff = D.siteAdmin === userId || (D.siteMod === userId && smCan(D, SM.SERVERS));   // site admins and site mods can open and run any server
  if (staff && userId && (st || (await D.first('SELECT 1 AS x FROM servers WHERE id=?', serverId)))) { if (!st) D.adminTouch = serverId; return adminStanding(st, serverId, D.siteMod === userId); }
  return st;
}
async function standingOf(D, serverId, userId) {
  const srv = await D.first('SELECT id, owner_id FROM servers WHERE id=?', serverId);
  if (!srv) return null;
  const mem = await D.first('SELECT nick, joined, timeout_until FROM members WHERE server_id=? AND user_id=?', serverId, userId);
  if (!mem) return null;
  const roles = await D.all('SELECT r.id, r.perms, r.position, r.is_default FROM roles r LEFT JOIN member_roles mr ON mr.role_id=r.id AND mr.user_id=? WHERE r.server_id=? AND (r.is_default=1 OR mr.user_id IS NOT NULL)', userId, serverId);
  let perms = 0;
  let top = -1;
  for (const r of roles) {
    perms |= r.perms;
    if (r.position > top) top = r.position;
  }
  const owner = srv.owner_id === userId;
  const rawPerms = perms;   // what the roles really hold, before Administrator turns everything on
  if (owner || perms & P.ADMIN) perms = ALL_PERMS;
  return { owner, perms, rawPerms, top: owner ? 1e9 : top, roleIds: roles.map((r) => r.id), nick: mem.nick, timeout: mem.timeout_until, serverId, userId };
}
// channel and category permissions: what a role or a person is allowed or denied in one channel (or every channel of a category), on top of what their roles give them server-wide
export const OVERWRITABLE = P.SEND | P.ATTACH | P.REACT | P.MENTION_EVERYONE | P.CONNECT;
// the order is the same as Discord's: the category first, then the channel; inside each, @everyone, then roles (all together), then the person
export async function chanStanding(D, ch, st) {
  if (!st || ch.server_id == null || st.owner || st.siteAdmin || (st.perms & P.ADMIN)) return st;
  const rows = await D.all("SELECT scope, target_type, target_id, allow, deny FROM perm_overwrites WHERE server_id=? AND ((scope='category' AND ref=?) OR (scope='channel' AND ref=?))", ch.server_id, String(ch.category || ''), String(ch.id));
  if (!rows.length) return st;
  const def = await D.first('SELECT id FROM roles WHERE server_id=? AND is_default=1', ch.server_id);
  let perms = st.perms;
  const apply = (allow, deny) => { perms = (perms & ~(deny & OVERWRITABLE)) | (allow & OVERWRITABLE); };
  for (const scope of ['category', 'channel']) {
    const mine = rows.filter((r) => r.scope === scope);
    const ev = mine.find((r) => r.target_type === 'role' && def && r.target_id === def.id);
    if (ev) apply(ev.allow, ev.deny);
    let a = 0, d = 0;
    for (const r of mine) if (r.target_type === 'role' && st.roleIds.includes(r.target_id) && !(def && r.target_id === def.id)) { a |= r.allow; d |= r.deny; }
    if (a || d) apply(a, d);
    const me = mine.find((r) => r.target_type === 'member' && r.target_id === st.userId);
    if (me) apply(me.allow, me.deny);
  }
  return { ...st, perms };
}
export const can = (st, bit) => !!st && (st.perms & bit) === bit;
// AutoMod skips the server owner, site admins and anyone whose roles carry "Bypass AutoMod". Administrator alone does NOT skip it (an admin who needs AutoMod just leaves the box off)
export const bypassesAutomod = (st) => !!st && (!!st.owner || !!st.siteAdmin || ((st.rawPerms ?? 0) & P.BYPASS_AUTOMOD) !== 0);
export function need(st, bit, what) {
  if (!st) bad('You are not in this server!', 403);
  if (!can(st, bit)) bad(what || 'You are not allowed to do that here!', 403);
}

// who can see a channel: everyone in the server, or only the roles and people listed on it (admins and the owner always can)
export function channelVisible(ch, st) {
  if (!st) return false;
  if (!ch.roles) return true;
  if (st.perms & P.ADMIN) return true;
  let list;
  try {
    list = JSON.parse(ch.roles);
  } catch (e) {
    return true;
  }
  if (st.roleIds.some((r) => list.includes(r))) return true;
  // people picked by name can see it too
  try { if (ch.users && st.userId && JSON.parse(ch.users).includes(st.userId)) return true; } catch (e) { /* no people list */ }
  return false;
}

// ---------- pictures and files (stored in pieces) ----------
export const CHUNK = 700 * 1024; // base64 characters per row
const IMG_TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}
export const isAnimated = (bytes, mime) => {
  if (mime === 'image/gif') return 1;
  if (mime === 'image/webp') {
    const s = String.fromCharCode(...bytes.slice(0, Math.min(bytes.length, 64)));
    return s.includes('ANIM') ? 1 : 0;
  }
  return 0;
};
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function saveBlob(D, { kind, mime, name, owner, bytes }) {
  const row = await D.first('INSERT INTO blobs(kind,mime,name,size,owner,created,ready) VALUES(?,?,?,?,?,?,0) RETURNING id', kind, mime, clean(name, 120), bytes.length, owner, Date.now());
  const b64 = toB64(bytes);
  const stmts = [];
  for (let i = 0, n = 0; i < b64.length || n === 0; i += CHUNK, n++) stmts.push(D.stmt('INSERT INTO blob_chunks(blob_id,idx,data) VALUES(?,?,?)', row.id, n, b64.slice(i, i + CHUNK)));
  await D.batch(stmts);
  await D.run('UPDATE blobs SET ready=1 WHERE id=?', row.id);
  return row.id;
}
export async function readBlob(D, id) {
  const b = await D.first('SELECT id, kind, mime, name, size, owner FROM blobs WHERE id=? AND ready=1', id);
  if (!b) return null;
  const chunks = await D.all('SELECT data FROM blob_chunks WHERE blob_id=? ORDER BY idx', id);
  return { ...b, bytes: fromB64(chunks.map((c) => c.data).join('')) };
}
export async function dropBlob(D, id) {
  if (!id) return;
  await D.batch([D.stmt('DELETE FROM blob_chunks WHERE blob_id=?', id), D.stmt('DELETE FROM blobs WHERE id=?', id)]);
}
// a data: URL from the browser (avatars, icons, emojis) as bytes, only if it really is an image of a size we allow
export function imageFromDataUrl(url, maxBytes) {
  const m = /^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ''));
  if (!m) bad('That is not a picture I can use (PNG, JPEG, GIF or WebP)!');
  const bytes = fromB64(m[2]);
  if (bytes.length > maxBytes) bad('That picture is too big (the limit is ' + Math.round(maxBytes / 1024) + ' KB)!', 413);
  const mime = sniffImage(bytes);
  if (!mime) bad('That file is not really a picture!');
  return { bytes, mime };
}
export { IMG_TYPES };

// Splash Effects: a message can carry an effect and a color ("glow:orange"); only these names are accepted
export const SPLASH_EFFECTS = ['ripple', 'waves', 'bubbles', 'droplets', 'caustics', 'shine', 'tide', 'foam', 'visualizer'];
export const SPLASH_COLORS = ['cyan', 'sky', 'blue', 'ice', 'deep', 'orange', 'amber', 'sunset'];
export function cleanSplash(v) {
  const m = /^([a-z]+):([a-z]+|#[0-9a-fA-F]{6})$/.exec(String(v || ''));
  return m && SPLASH_EFFECTS.includes(m[1]) && (SPLASH_COLORS.includes(m[2]) || m[2][0] === '#') ? m[1] + ':' + m[2].toLowerCase() : '';
}
