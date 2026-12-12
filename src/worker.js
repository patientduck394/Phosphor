// Phosphor: team chat with servers, channels, roles, custom emojis and direct messages.
// A Cloudflare Worker + D1 database + one Durable Object (the live connection hub).
// Everything under /api is handled here, /ws opens the live connection, and the pages come from /public.

import { HttpError, json, db, bad, authUser, readJson, SM_DEFAULT, SM_ALL } from './lib.js';
import { DDL, SCHEMA_VERSION, MIGRATE_32, MIGRATE_31, MIGRATE_30, MIGRATE_2, MIGRATE_3, MIGRATE_4, MIGRATE_5, MIGRATE_6, MIGRATE_8, MIGRATE_9, MIGRATE_10, MIGRATE_11, MIGRATE_13, MIGRATE_14, MIGRATE_15, MIGRATE_16, MIGRATE_17, MIGRATE_18, MIGRATE_19, MIGRATE_23, MIGRATE_25, MIGRATE_28 } from './schema.js';
import { routes } from './api.js';
import { routes2 } from './api2.js';
import { routes3 } from './api3.js';
import { routes4 } from './api4.js';
import { routes5, preflight, corsHeaders } from './api5.js';
import { routes6 } from './api6.js';
import { routes7, adminNote } from './api7.js';
import { routes8 } from './api8.js';
import { routes9 } from './api9.js';
import { routes10 } from './api10.js';
import { routes11 } from './api11.js';
import { routes12 } from './omicron.js';
import { routes13 } from './api13.js';
import { routes14 } from './api14.js';
import { routes15 } from './api15.js';
import { routes16, whoIs, deviceCookie } from './api16.js';
import { routes17 } from './api17.js';
import { routes18 } from './api18.js';
import { routes19, sweepStatuses } from './api19.js';
import { routes20 } from './api20.js';
import { audienceOf } from './core.js';

export { Hub } from './hub.js';

const ALL = [...routes, ...routes2, ...routes3, ...routes4, ...routes5, ...routes6, ...routes7, ...routes8, ...routes9, ...routes10, ...routes11, ...routes12, ...routes13, ...routes14, ...routes15, ...routes16, ...routes17, ...routes18, ...routes19, ...routes20];
let ready = false;

async function ensureSchema(env) {
  if (ready) return;
  const D = db(env);
  let have = 0;
  try {
    const r = await D.first("SELECT v FROM meta WHERE k='schema'");
    have = r ? Number(r.v) : 0;
  } catch (e) {
    have = 0;
  }
  if (have < SCHEMA_VERSION) {
    await D.batch(DDL.map((s) => D.stmt(s)));
    if (have < 2) for (const q of MIGRATE_2) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 32) for (const q of MIGRATE_32) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 31) for (const q of MIGRATE_31) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 30) for (const q of MIGRATE_30) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 28) for (const q of MIGRATE_28) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 25) for (const q of MIGRATE_25) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 24) for (const q of MIGRATE_23) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 19) for (const q of MIGRATE_19) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 18) for (const q of MIGRATE_18) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 17) for (const q of MIGRATE_17) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 16) for (const q of MIGRATE_16) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 15) for (const q of MIGRATE_15) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 14) for (const q of MIGRATE_14) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 13) for (const q of MIGRATE_13) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 11) for (const q of MIGRATE_11) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 10) for (const q of MIGRATE_10) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 9) for (const q of MIGRATE_9) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 8) for (const q of MIGRATE_8) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 6) for (const q of MIGRATE_6) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 5) for (const q of MIGRATE_5) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 4) for (const q of MIGRATE_4) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    if (have < 3) for (const q of MIGRATE_3) await D.run(q).catch((e) => console.log('migrate note', String(e.message).slice(0, 80)));
    await D.run("INSERT INTO meta(k,v) VALUES('schema',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(SCHEMA_VERSION));
  }
  ready = true;
}

// Onehub (the Radii tablet site) and the main Radii Office site may call this API from their own pages, with the visitor's sign-in cookie (they share the radii-office.com site)
const FRIENDS = new Set(['https://onehub.radii-office.com', 'https://radii-office.com']);
const friend = (req) => { const o = req.headers.get('origin'); return o && FRIENDS.has(o) ? o : ''; };
const withCors = (res, o) => { if (!o) return res; try { res.headers.set('access-control-allow-origin', o); res.headers.set('access-control-allow-credentials', 'true'); res.headers.append('vary', 'Origin'); } catch (e) { /* a response that cannot take headers */ } return res; };

async function route(req, env, url, ctx) {
  const D = db(env);
  if (url.pathname === '/ws') {
    const me = await authUser(D, req);
    if (!me) return new Response('Sign in first', { status: 401 });
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== url.host && !FRIENDS.has(origin)) return new Response('Wrong origin', { status: 403 });
    const headers = new Headers(req.headers);
    headers.set('x-uid', String(me.id));
    headers.set('x-audience', JSON.stringify(await audienceOf(D, me.id)));
    return env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/connect', { headers });
  }
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
  if (req.method === 'OPTIONS' && /^\/api\/files\/[a-z][a-z0-9]{11}(\/sync)?$/.test(url.pathname)) return preflight(req);
  for (const [method, pattern, handler, opts] of ALL) {
    if (method !== req.method) continue;
    const m = pattern.exec(url.pathname);
    if (!m) continue;
    const o = opts || {};
    let me = null;
    if (!o.public) {
      me = await authUser(D, req);
      if (!me) bad('Sign in first!', 401);
    } else me = await authUser(D, req);
    if (req.method !== 'GET' && req.method !== 'HEAD' && !o.noOrigin) {
      const origin = req.headers.get('origin');
      if (origin && new URL(origin).host !== url.host && !FRIENDS.has(origin)) bad('That request came from the wrong place!', 403);
    }
    // site admins can run every server (see standing() in lib.js)
    if (me && (env.ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(String(me.username).toLowerCase())) D.siteAdmin = me.id;
    // site mods (the MODS list) are a smaller kind of admin: they can run every server and handle reports, but cannot ban or suspend accounts, delete servers, give badges, speak as others or edit others' messages
    else if (me && ((env.MODS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(String(me.username).toLowerCase()) || (await D.first('SELECT 1 AS x FROM site_mods WHERE user_id=?', me.id).catch(() => null)))) D.siteMod = me.id;
    if (me && D.siteMod === me.id) { const pr = await D.first('SELECT perms FROM site_mods WHERE user_id=?', me.id).catch(() => null); D.modPerms = pr && pr.perms >= 0 ? pr.perms : SM_DEFAULT; }
    if (me && D.siteAdmin === me.id) D.modPerms = SM_ALL;
    sweepStatuses(env, D);   // statuses that ran out are cleared (at most every half minute)
    let cache;
    const who = whoIs(req);
    const x = { env, D, req, url, me, who, ctx, body: (limit) => (cache ||= readJson(req, limit)) };
    const out = await handler(x, m);
    // every browser gets a long-lived device id, so a banned device cannot make new accounts
    if (who.isNew) { try { out.headers.append('set-cookie', deviceCookie(req, who.dev)); } catch (e) { /* a response that cannot take a header */ } }
    // an admin changing something in a server they are not a member of is written in the admin log
    if (D.adminTouch && req.method !== 'GET' && req.method !== 'HEAD' && !/\/messages$/.test(url.pathname)) { try { await adminNote(D, me.id, 'server_action', '#' + D.adminTouch, req.method + ' ' + url.pathname); } catch (e) { /* the log is best effort */ } }
    return out;
  }
  bad('There is nothing at that address!', 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const fo = url.pathname.startsWith('/api/') ? friend(req) : '';
    if (fo && req.method === 'OPTIONS' && !/^\/api\/files\/[a-z][a-z0-9]{11}(\/sync)?$/.test(url.pathname)) return withCors(new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } }), fo);
    try {
      await ensureSchema(env);
      return withCors(await route(req, env, url, ctx), fo);
    } catch (e) {
      if (e instanceof HttpError) return withCors(json({ error: e.message }, e.status, /^\/api\/files\/[a-z]/.test(url.pathname) ? corsHeaders(req) : {}), fo);
      console.error(e);
      return withCors(json({ error: 'Something went wrong on our side. Try again!' }, 500), fo);
    }
  },
};
