// Phosphor API, part 17: switching accounts. When you sign in to another account while one is already signed in, the first one is remembered
// (its sign-in token is kept in a second HttpOnly cookie, "psw", which pages cannot read) so you can jump back and forth without typing passwords.
// Up to 5 accounts are remembered. Switching puts the chosen account's token in the normal sid cookie and remembers the one you leave.

import { bad, json, cookie, sha256 } from './lib.js';

const MAX = 5;
const TOKEN = /^[a-f0-9]{64}$/;
const readCookie = (req, name) => { const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]*)').exec(req.headers.get('cookie') || ''); return m ? m[1] : ''; };
const remembered = (req) => readCookie(req, 'psw').split(',').filter((t) => TOKEN.test(t));
const pswCookie = (req, tokens) => `psw=${tokens.join(',')}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${tokens.length ? 30 * 86400 : 0}` + (new URL(req.url).protocol === 'https:' ? '; Secure' : '');

// which user a token belongs to (null when the session is gone, expired or the account is suspended)
async function ownerOf(D, token) {
  const r = await D.first('SELECT u.id, u.username, u.display, u.color, u.avatar, u.suspended FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND (s.expires IS NULL OR s.expires>?)', await sha256(token), Date.now());
  return r && !r.suspended ? r : null;
}
const brief2 = (u) => ({ id: u.id, username: u.username, display: u.display, color: u.color || null, avatar: u.avatar || null });

// called by sign-in and sign-up: keep the account that was signed in before, and every other remembered one, but never the new account itself
export async function rememberOthers(x, res, newUserId) {
  const { D, req } = x;
  const keep = [];
  const seen = new Set();
  const cur = readCookie(req, 'sid');
  for (const t of [cur, ...remembered(req)]) {
    if (!TOKEN.test(t) || keep.includes(t)) continue;
    const u = await ownerOf(D, t);
    if (!u || u.id === newUserId || seen.has(u.id)) continue;
    seen.add(u.id);
    keep.push(t);
  }
  const list = keep.slice(0, MAX - 1);
  if (list.length || remembered(req).length) res.headers.append('set-cookie', pswCookie(req, list));
  return res;
}

async function listAccounts(x) {
  const { D, req, me } = x;
  const out = [];
  const seen = new Set([me.id]);
  for (const t of remembered(req)) {
    const u = await ownerOf(D, t);
    if (u && !seen.has(u.id)) { seen.add(u.id); out.push(brief2(u)); }
  }
  return json({ current: brief2(me), accounts: out, max: MAX });
}
async function switchTo(x) {
  const { D, req, me } = x;
  const id = Number((await x.body()).id);
  const toks = remembered(req);
  let pick = null;
  for (const t of toks) { const u = await ownerOf(D, t); if (u && u.id === id) { pick = t; break; } }
  if (!pick) bad('That account is not signed in on this device any more. Add it again!', 404);
  const rest = toks.filter((t) => t !== pick);
  const cur = readCookie(req, 'sid');
  if (TOKEN.test(cur)) rest.unshift(cur);
  const res = json({ ok: true, id });
  res.headers.append('set-cookie', cookie(req, pick, 30 * 86400));
  res.headers.append('set-cookie', pswCookie(req, rest.slice(0, MAX - 1)));
  return res;
}
async function forget(x) {
  const { D, req } = x;
  const id = Number((await x.body()).id);
  const toks = remembered(req);
  const keep = [];
  for (const t of toks) {
    const u = await ownerOf(D, t);
    if (u && u.id === id) await D.run('DELETE FROM sessions WHERE hash=?', await sha256(t));
    else keep.push(t);
  }
  const res = json({ ok: true });
  res.headers.append('set-cookie', pswCookie(req, keep));
  return res;
}

export const routes17 = [
  ['GET', /^\/api\/accounts$/, listAccounts],
  ['POST', /^\/api\/accounts\/switch$/, switchTo],
  ['POST', /^\/api\/accounts\/forget$/, forget],
];
