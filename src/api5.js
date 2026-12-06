// Phosphor API, part 5: Radii files shared in chat. A file sent in a message can be opened as a LIVE shared copy: this Worker keeps the text,
// merges everyone's edits (the same merge Overshare uses) and the Radii apps talk to it through the same calls as an Overshare file
// (GET /api/files/<slug> and POST /api/files/<slug>/sync, the key in the x-overshare-key header), so apps open it with #overshare=<slug>.<key>&o=phosphor.

import { bad, json, readBlob } from './lib.js';
import { merge, mergeStrict } from './merge.js';

const MAX_FILE = 400000;   // characters, like Overshare
const KEEP_REVS = 40;
const SLUG = /^[a-z][a-z0-9]{11}$/;
const SITES = new Set(['https://radii-office.com', 'https://www.radii-office.com', 'https://radii-office.pages.dev']);
const RADII_EXT = /\.(kd|kn|ka|tk|kh|kv|zr|kc|ks|kfe|radii|omicron\.json)$/i;
const looksJson = (t) => /^\s*[\[{]/.test(t);
const validJson = (t) => { try { JSON.parse(t); return true; } catch (e) { return false; } };
const hexKey = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
const randSlug = () => 'abcdefghijklmnopqrstuvwxyz'[crypto.getRandomValues(new Uint8Array(1))[0] % 26] + hexKey(6).slice(0, 11);

// the Radii apps are on radii-office.com, this API is on another address: they may read and sync a live file, with its key, nothing else.
// (A page on localhost may too: the key is what protects a file, and the apps are tested that way.)
function allowed(req) {
  const o = req.headers.get('origin') || '';
  return SITES.has(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : '';
}
export const corsHeaders = (req) => {
  const o = allowed(req);
  return o ? { 'access-control-allow-origin': o, vary: 'Origin' } : {};
};
export function preflight(req) {
  const o = allowed(req);
  if (!o) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': o, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, x-overshare-key', 'access-control-max-age': '86400', vary: 'Origin' } });
}
const reply = (x, obj, status = 200) => json(obj, status, corsHeaders(x.req));
function textOk(s) {
  if (typeof s !== 'string') bad('Send the file as text!');
  if (s.length > MAX_FILE) bad('That file is too big. The limit is about 400,000 characters!', 413);
  if (s.includes('\u0000')) bad('That looks like a picture or program, not a text file!');
  return s.replace(/\r\n?/g, '\n');
}
async function loadLive(x, slug) {
  const key = x.req.headers.get('x-overshare-key') || '';
  const f = await x.D.first('SELECT * FROM live_files WHERE slug=?', slug);
  // the same answer for a wrong key and a missing file, so keys cannot be guessed one by one
  if (!f || !key || key !== f.secret) bad('That shared file was not found, or its link is turned off!', 404);
  return f;
}

// someone who can see a message with a Radii file turns it into a live copy (made once, then everybody who opens it joins the same one)
async function makeLive(x) {
  const { D, me } = x;
  const b = await x.body(2000);
  const id = Number(b.blob);
  if (!id) bad('Which file?');
  const old = await D.first('SELECT slug, secret, name FROM live_files WHERE src_blob=?', id);
  if (old) return json({ slug: old.slug, key: old.secret, name: old.name });
  const blob = await readBlob(D, id);
  if (!blob || blob.kind !== 'file') bad('That file is gone!', 404);
  if (!RADII_EXT.test(blob.name)) bad('That is not a Radii Office file!');
  const text = textOk(new TextDecoder('utf-8', { fatal: false }).decode(blob.bytes));
  const slug = randSlug();
  const secret = hexKey(12);
  const now = Date.now();
  await D.batch([
    D.stmt('INSERT INTO live_files(slug,secret,name,content,rev,src_blob,owner_id,created,updated) VALUES(?,?,?,?,1,?,?,?,?)', slug, secret, blob.name, text, id, me.id, now, now),
    D.stmt('INSERT INTO live_revs(slug,rev,content,by,created) VALUES(?,?,?,?,?)', slug, 1, text, me.username || '', now),
  ]);
  return json({ slug, key: secret, name: blob.name });
}

async function readLive(x, m) {
  const f = await loadLive(x, m[1]);
  return reply(x, { file: { slug: f.slug, name: f.name, rev: f.rev, role: 'edit', keys: false, link: 'edit' }, content: f.content, here: [] });
}

// the heartbeat: send what you have, get back what changed (three-way merge by lines, like Overshare)
async function syncLive(x, m) {
  const { D } = x;
  const f = await loadLive(x, m[1]);
  const b = await x.body(MAX_FILE * 2 + 3000);
  const baseRev = Math.floor(+b.rev) || 0;
  let cur = f;
  if (typeof b.text === 'string') {
    const mine = textOk(b.text);
    if (mine !== cur.content) {
      let next = mine;
      if (baseRev !== cur.rev) {
        const base = await D.first('SELECT content FROM live_revs WHERE slug=? AND rev=?', cur.slug, baseRev);
        if (!base) return reply(x, { rev: cur.rev, text: cur.content, reset: true, here: [] });
        next = looksJson(base.content) ? mergeStrict(base.content, cur.content, mine) : merge(base.content, cur.content, mine);
        if (looksJson(base.content) && !validJson(next)) next = mine;   // never save a broken file: your version wins whole
      }
      if (next !== cur.content) {
        const rev = cur.rev + 1;
        const now = Date.now();
        await D.batch([
          D.stmt('UPDATE live_files SET content=?, rev=?, updated=? WHERE slug=? AND rev=?', next, rev, now, cur.slug, cur.rev),
          D.stmt('INSERT OR REPLACE INTO live_revs(slug,rev,content,by,created) VALUES(?,?,?,?,?)', cur.slug, rev, next, String(b.name || 'Guest').slice(0, 24), now),
          D.stmt('DELETE FROM live_revs WHERE slug=? AND rev<=?', cur.slug, rev - KEEP_REVS),
        ]);
        cur = { ...cur, content: next, rev };
      }
    }
  }
  const out = { rev: cur.rev, here: [] };
  if (typeof b.text === 'string' ? b.text.replace(/\r\n?/g, '\n') !== cur.content : cur.rev !== baseRev) out.text = cur.content;
  return reply(x, out);
}

export const routes5 = [
  ['POST', /^\/api\/live$/, makeLive],
  ['GET', /^\/api\/files\/([a-z][a-z0-9]{11})$/, readLive, { public: true, noOrigin: true }],
  ['POST', /^\/api\/files\/([a-z][a-z0-9]{11})\/sync$/, syncLive, { public: true, noOrigin: true }],
];
