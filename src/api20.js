// Phosphor API, part 20: Apps (bots written in BotScript, see botscript.js). People make an app, write its script, and install it in the servers they manage.
// An app is a member of the server (a user with bot=1). When something happens (a message, a reaction, someone joining) the script runs once, writes down what it wants
// done, and the actions below are carried out, each one checked against what the app was allowed to do when it was installed.
import { bad, json, clean, cleanName, rate, standing, need, can, P, hex, SM, smCan, saveBlob, dropBlob, imageFromDataUrl } from './lib.js';
import { publish, brief, usersById, viewers, serverMembers, hydrate, audit, audienceOf } from './core.js';
import { leaveVoice } from './api3.js';
import { runBot, checkBot, linksIn, literalsIn, LIMITS, PERMS } from './botscript.js';

const PALLY_BASE = 'https://pally.radii-office.com/';
const MAX_BOTS = 10;
const SERVER_BOTS = 20;
const NEW_APP = `# ==Bot==
# @name My app
# @license = Unlicense
# ==/Bot==

# Say hello when somebody says hello (tr = a trigger)
@tr("hello")
def greet(msg):
    reply("Hi " + msg.author + "!")
    react("👋")

# A command: !roll 20
@cmd("roll")
def roll(msg):
    sides = 6
    if len(msg.args) > 0:
        sides = int(msg.args[0])
    send("You rolled a " + str(randint(1, sides)) + "!")
    react("🎲", last_message)
`;

// ---------- the actions an app asked for ----------
const hits = new Map();
function busy(botId) {   // an app that is run far too often is skipped for a while
  const t = Date.now(), r = hits.get(botId);
  if (!r || r.reset < t) { hits.set(botId, { n: 1, reset: t + 60000 }); if (hits.size > 2000) hits.clear(); return false; }
  return ++r.n > 90;
}
async function logs(D, botId, serverId, kind, texts) {
  const list = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).slice(0, 10);
  if (!list.length) return;
  for (const t of list) await D.run('INSERT INTO bot_logs(bot_id,server_id,ts,kind,text) VALUES(?,?,?,?,?)', botId, serverId || 0, Date.now(), kind, String(t).slice(0, 400));
  await D.run('DELETE FROM bot_logs WHERE bot_id=? AND id NOT IN (SELECT id FROM bot_logs WHERE bot_id=? ORDER BY id DESC LIMIT 100)', botId, botId);
}
async function fetchPally(env, link) {
  if (!env.PALLY || !env.BOT_SECRET) return null;
  try {
    const r = await env.PALLY.fetch('https://pally/api/peek?id=' + link.id + '&k=' + link.key, { headers: { 'x-bot-secret': env.BOT_SECRET } });
    if (!r.ok) return null;
    const t = await r.text();
    if (t.length > 3 * 1024 * 1024) return null;
    const j = JSON.parse(t);
    return j && j.doc && Array.isArray(j.doc.pages) ? { doc: j.doc, IMG: j.IMG || {} } : null;
  } catch (e) { return null; }
}
async function shareDesign(env, doc, IMG) {
  if (!env.PALLY || !env.BOT_SECRET) throw new Error('Pally is not connected here!');
  const r = await env.PALLY.fetch('https://pally/api/bot-new', { method: 'POST', headers: { 'x-bot-secret': env.BOT_SECRET, 'content-type': 'application/json' }, body: JSON.stringify({ doc, IMG }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error(j.error || 'Pally could not keep that design!');
  return PALLY_BASE + '#/v/' + j.id + '.' + j.view;
}

// a design drawn to a PNG picture by Pally (its own browser draws it, so chips, effects and fonts look just like in Pally)
async function renderDesign(env, doc, IMG, page, max) {
  if (!env.PALLY || !env.BOT_SECRET) throw new Error('Pally is not connected here!');
  const r = await env.PALLY.fetch('https://pally/api/render', { method: 'POST', headers: { 'x-bot-secret': env.BOT_SECRET, 'content-type': 'application/json' }, body: JSON.stringify({ doc, IMG, page: page || 0, max: max || 1600 }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'The picture could not be drawn!'); }
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length < 100 || bytes.length > 5 * 1024 * 1024) throw new Error('The picture came out the wrong size!');
  return bytes;
}

// everything a run needs that has to be fetched first (the script itself cannot wait for the network)
async function prepare(env, D, bot, sid, event) {
  const kvRows = await D.all('SELECT k, v FROM bot_kv WHERE bot_id=? AND server_id=? LIMIT 200', bot.id, sid);
  const kv = {};
  for (const r of kvRows) { try { kv[r.k] = JSON.parse(r.v); } catch (e) { /* skip */ } }
  const designs = {};
  const names = literalsIn(bot.code).slice(0, 30);
  if (names.length) {
    const rows = await D.all(`SELECT name, doc, imgs FROM bot_designs WHERE bot_id=? AND name IN (${names.map(() => '?').join(',')}) LIMIT 8`, bot.id, ...names);
    for (const r of rows) { try { designs[r.name] = { doc: JSON.parse(r.doc), IMG: JSON.parse(r.imgs || '{}') }; } catch (e) { /* skip */ } }
  }
  const pally = {};
  const links = linksIn(bot.code + ' ' + String((event.fields && event.fields.content) || '') + ' ' + JSON.stringify(kv).slice(0, 4000));
  for (const l of links) { const d = await fetchPally(env, l); if (d) pally[l.id] = d; }
  // the newest messages of the channel (newest first), for the last_message list
  let recent = [];
  if (event.channel_id) {
    const rows = await D.all("SELECT m.id, m.content, m.author_id, u.username, u.display, u.bot FROM messages m JOIN users u ON u.id=m.author_id WHERE m.channel_id=? AND m.kind='msg' ORDER BY m.id DESC LIMIT 10", event.channel_id);
    recent = rows.map((r) => ({ id: r.id, content: String(r.content || '').slice(0, 2000), author: r.username, author_name: r.display || r.username, author_id: r.author_id, is_bot: !!r.bot, mine: r.author_id === bot.user_id }));
  }
  return { kv, designs, pally, recent };
}

async function findChannel(D, sid, ref, fallbackId) {
  if (ref === null || ref === undefined || ref === '') ref = fallbackId;
  if (!ref) return null;
  const num = Number(ref);
  const ch = Number.isInteger(num) && num > 0
    ? await D.first('SELECT * FROM channels WHERE id=? AND server_id=?', num, sid)
    : await D.first('SELECT * FROM channels WHERE server_id=? AND lower(name)=lower(?)', sid, String(ref).replace(/^#/, ''));
  if (!ch || ['voice', 'forum', 'gallery', 'whiteboard'].includes(ch.type)) return null;
  return ch;
}
async function memberByRef(D, sid, ref) {
  const key = String(ref || '').replace(/^@/, '').trim();
  if (!key) return null;
  const num = Number(key);
  return Number.isInteger(num) && num > 0
    ? D.first('SELECT u.id, u.username, u.bot FROM users u JOIN members m ON m.user_id=u.id AND m.server_id=? WHERE u.id=?', sid, num)
    : D.first('SELECT u.id, u.username, u.bot FROM users u JOIN members m ON m.user_id=u.id AND m.server_id=? WHERE lower(u.username)=lower(?)', sid, key);
}

// change an app's own profile: name, bio, status, color and picture. pic: undefined = leave it, null = take it off, bytes = a new picture
export async function applyBotProfile(env, D, bot, p) {
  await rate(D, 'botprofile:' + bot.id, 12, 3600);
  const sets = [], vals = [], bsets = [], bvals = [];
  if (p.name !== undefined) { const n = cleanName(p.name, 32); if (!n) throw new Error('A name cannot be empty!'); sets.push('display=?'); vals.push(n); bsets.push('name=?'); bvals.push(n); }
  if (p.bio !== undefined) { sets.push('bio=?'); vals.push(clean(p.bio, 300)); }
  if (p.status !== undefined) { sets.push('status_text=?', 'status_until=?'); vals.push(clean(p.status, 100), 0); }
  if (p.color !== undefined) { if (!/^#[0-9a-fA-F]{6}$/.test(String(p.color))) throw new Error('A color looks like #ff9b3d!'); sets.push('color=?'); vals.push(String(p.color).toLowerCase()); }
  if (p.pic !== undefined) {
    const old = await D.first('SELECT avatar FROM users WHERE id=?', bot.user_id);
    if (p.pic === null) sets.push('avatar=NULL');
    else {
      const b = p.pic;
      const ok = b.length > 8 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x47 && b[1] === 0x49) || (b[0] === 0x52 && b[1] === 0x49));
      if (!ok) throw new Error('That is not a picture I can use!');
      if (b.length > 256 * 1024) throw new Error('That picture is too big for a profile (the limit is 256 KB)!');
      const mime = b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b[0] === 0x47 ? 'image/gif' : 'image/webp';
      const id = await saveBlob(D, { kind: 'avatar', mime, owner: bot.user_id, bytes: b });
      sets.push('avatar=?'); vals.push(id);
    }
    if (old && old.avatar && !(await D.first('SELECT 1 AS x FROM avatar_pics WHERE blob_id=?', old.avatar))) await dropBlob(D, old.avatar);
  }
  if (!sets.length) return;
  await D.run(`UPDATE users SET ${sets.join(', ')} WHERE id=?`, ...vals, bot.user_id);
  if (bsets.length) await D.run(`UPDATE bots SET ${bsets.join(', ')}, updated=? WHERE id=?`, ...bvals, Date.now(), bot.id);
  const u = await D.first('SELECT id, username, display, color, bio, status_text, avatar, banner, pronouns FROM users WHERE id=?', bot.user_id);
  await publish(env, await audienceOf(D, bot.user_id), 'user_update', { user: { ...brief(u), bio: u.bio, status_text: u.status_text, banner: u.banner, pronouns: u.pronouns } });
}

async function execActions(env, D, bot, inst, event, run) {
  const sid = inst.server_id, perms = new Set(String(inst.perms || '').split(',').filter(Boolean));
  const refs = {};
  const botUser = (await usersById(D, [bot.user_id])).get(bot.user_id);
  const instStanding = await standing(D, sid, inst.installed_by);   // moderation is done with what the person who installed the app is allowed to do
  const errors = [];
  const resolveMsg = async (t) => {
    const id = typeof t === 'string' && t[0] === '~' ? refs[t] : Number(t);
    if (!id) throw new Error('I do not know which message you mean!');
    const m = await D.first('SELECT m.*, c.server_id AS sid FROM messages m JOIN channels c ON c.id=m.channel_id WHERE m.id=?', id);
    if (!m || m.sid !== sid) throw new Error('That message is not in this server!');
    return m;
  };
  const post = async (ch, content, replyTo, fileBlob) => {
    try { await rate(D, 'bot:' + bot.id + ':' + ch.id, 30, 60); } catch (e) { throw new Error('This app is sending too fast, slow down!'); }
    const row = await D.first('INSERT INTO messages(channel_id, author_id, content, reply_to, created) VALUES(?,?,?,?,?) RETURNING *', ch.id, bot.user_id, content, replyTo || null, Date.now());
    if (fileBlob) await D.run('INSERT INTO msg_files(message_id,blob_id,name,mime,size) VALUES(?,?,?,?,?)', row.id, fileBlob.id, fileBlob.name, 'image/png', fileBlob.size);
    await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, ch.id);
    const [out] = await hydrate(D, [row], 0);
    await publish(env, await viewers(D, ch), 'message_create', { message: out, channel_id: ch.id, server_id: sid, mention_targets: [] });
    return row.id;
  };
  const chOfMsg = async (m) => D.first('SELECT * FROM channels WHERE id=?', m.channel_id);
  const victim = async (ref, bit, what) => {
    if (!perms.has('moderate')) throw new Error('This app was not given the moderate power!');
    if (!instStanding || !(instStanding.owner || can(instStanding, bit))) throw new Error('The person who installed this app cannot ' + what + ' people!');
    const u = await memberByRef(D, sid, ref);
    if (!u) throw new Error('I could not find ' + String(ref) + ' in this server!');
    if (u.bot || u.id === bot.user_id) throw new Error('Apps cannot ' + what + ' other apps!');
    const t = await standing(D, sid, u.id);
    if (!t || t.owner || (!instStanding.owner && t.top >= instStanding.top)) throw new Error('This app cannot ' + what + ' ' + u.username + '!');
    return u;
  };
  for (const a of run.actions) {
    try {
      if (a.k === 'send' || a.k === 'design') {
        if (!perms.has('send')) throw new Error('This app was not given the send power!');
        if (a.k === 'design' && !perms.has('designs')) throw new Error('This app was not given the designs power!');
        const ch = await findChannel(D, sid, a.channel, event.channel_id || inst.system_channel);
        if (!ch) throw new Error('I could not find a text channel to send to!');
        let text = a.text, fileBlob = null;
        if (a.k === 'design') {
          const note = [];
          if (a.mode !== 'link') {
            try {
              const bytes = await renderDesign(env, a.doc, a.IMG, a.page);
              const id = await saveBlob(D, { kind: 'file', mime: 'image/png', name: 'design.png', owner: bot.user_id, bytes });
              fileBlob = { id, name: 'design.png', size: bytes.length };
            } catch (e) { errors.push('design picture: ' + (e && e.message ? e.message : e) + ' (sent the link instead)'); a.mode = 'link'; }
          }
          if (a.mode !== 'image') note.push(await shareDesign(env, a.doc, a.IMG));
          text = [a.text, ...note].filter(Boolean).join('\n');
          if (!text && !fileBlob) text = 'A Pally design';
        }
        refs[a.ref] = await post(ch, text, a.reply_to, fileBlob);
      } else if (a.k === 'profile') {
        const patch = { name: a.name, bio: a.bio, status: a.status, color: a.color };
        if (a.avatar === null) patch.pic = null;
        else if (a.avatar) patch.pic = await renderDesign(env, a.avatar.doc, a.avatar.IMG, a.avatar.page, 256);
        await applyBotProfile(env, D, bot, patch);
      } else if (a.k === 'react') {
        if (!perms.has('react')) throw new Error('This app was not given the react power!');
        const m = await resolveMsg(a.target), ch = await chOfMsg(m);
        if (!a.emoji || /[<>"'&]/.test(a.emoji)) throw new Error('That emoji does not work!');
        if (a.on) {
          const n = await D.first('SELECT COUNT(DISTINCT emoji) AS n FROM reactions WHERE message_id=?', m.id);
          if (n.n >= 20 && !(await D.first('SELECT 1 AS x FROM reactions WHERE message_id=? AND emoji=?', m.id, a.emoji))) throw new Error('A message can have up to 20 different reactions!');
          await D.run('INSERT OR IGNORE INTO reactions(message_id,user_id,emoji) VALUES(?,?,?)', m.id, bot.user_id, a.emoji);
        } else await D.run('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?', m.id, bot.user_id, a.emoji);
        const c = await D.first('SELECT COUNT(*) AS n FROM reactions WHERE message_id=? AND emoji=?', m.id, a.emoji);
        await publish(env, await viewers(D, ch), a.on ? 'reaction_add' : 'reaction_remove', { message_id: m.id, channel_id: ch.id, emoji: a.emoji, user_id: bot.user_id, user: brief(botUser), count: c.n });
      } else if (a.k === 'edit') {
        if (!perms.has('send')) throw new Error('This app was not given the send power!');
        const m = await resolveMsg(a.target), ch = await chOfMsg(m);
        if (m.author_id !== bot.user_id) throw new Error('An app can only edit its own messages!');
        await D.run('UPDATE messages SET content=?, edited=? WHERE id=?', a.text, Date.now(), m.id);
        const [out] = await hydrate(D, [await D.first('SELECT * FROM messages WHERE id=?', m.id)], 0);
        await publish(env, await viewers(D, ch), 'message_update', { message: out, channel_id: ch.id });
      } else if (a.k === 'delete') {
        const m = await resolveMsg(a.target), ch = await chOfMsg(m);
        if (m.author_id !== bot.user_id) {
          if (!perms.has('moderate')) throw new Error('This app was not given the moderate power!');
          if (!instStanding || !(instStanding.owner || can(instStanding, P.MANAGE_MESSAGES))) throw new Error('The person who installed this app cannot delete messages!');
        } else if (!perms.has('send')) throw new Error('This app was not given the send power!');
        await D.batch([D.stmt('DELETE FROM reactions WHERE message_id=?', m.id), D.stmt('DELETE FROM msg_files WHERE message_id=?', m.id), D.stmt('DELETE FROM messages WHERE id=?', m.id)]);
        await publish(env, await viewers(D, ch), 'message_delete', { message_id: m.id, channel_id: ch.id });
      } else if (a.k === 'pin') {
        if (!perms.has('moderate')) throw new Error('This app was not given the moderate power!');
        if (!instStanding || !(instStanding.owner || can(instStanding, P.MANAGE_MESSAGES))) throw new Error('The person who installed this app cannot pin messages!');
        const m = await resolveMsg(a.target), ch = await chOfMsg(m);
        if (a.on && (await D.first('SELECT COUNT(*) AS n FROM messages WHERE channel_id=? AND pinned=1', ch.id)).n >= 50) throw new Error('A channel can have up to 50 pins!');
        await D.run('UPDATE messages SET pinned=? WHERE id=?', a.on ? 1 : 0, m.id);
        const [out] = await hydrate(D, [await D.first('SELECT * FROM messages WHERE id=?', m.id)], 0);
        await publish(env, await viewers(D, ch), 'message_update', { message: out, channel_id: ch.id });
      } else if (a.k === 'timeout') {
        const u = await victim(a.user, P.TIMEOUT, 'time out');
        const secs = Math.max(0, Math.min(28 * 86400, a.seconds));
        await D.run('UPDATE members SET timeout_until=? WHERE server_id=? AND user_id=?', secs ? Date.now() + secs * 1000 : 0, sid, u.id);
        await audit(D, sid, bot.user_id, secs ? 'timeout' : 'timeout_end', String(u.id), (secs ? Math.round(secs / 60) + ' min' : '') + ' by app ' + bot.name);
        const row = await D.first('SELECT nick, timeout_until FROM members WHERE server_id=? AND user_id=?', sid, u.id);
        await publish(env, await serverMembers(D, sid), 'member_update', { server_id: sid, user_id: u.id, nick: row.nick, timeout: row.timeout_until });
      } else if (a.k === 'warn') {
        const u = await victim(a.user, P.KICK, 'warn');
        await D.run('INSERT INTO warnings(server_id,user_id,mod_id,reason,created) VALUES(?,?,?,?,?)', sid, u.id, inst.installed_by, a.reason || 'Warned by app ' + bot.name, Date.now());
      } else if (a.k === 'kick' || a.k === 'ban') {
        const u = await victim(a.user, a.k === 'kick' ? P.KICK : P.BAN, a.k);
        await leaveVoice(env, D, u.id);
        const del = [D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', sid, u.id), D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=?', sid, u.id)];
        if (a.k === 'ban') del.unshift(D.stmt('INSERT OR REPLACE INTO bans(server_id,user_id,reason,by_id,created) VALUES(?,?,?,?,?)', sid, u.id, a.reason || 'Banned by app ' + bot.name, inst.installed_by, Date.now()));
        await D.batch(del);
        await audit(D, sid, bot.user_id, a.k, String(u.id), 'by app ' + bot.name);
        await publish(env, [u.id], 'server_delete', { server_id: sid });
        await publish(env, await serverMembers(D, sid), 'member_remove', { server_id: sid, user_id: u.id });
      }
    } catch (e) { console.error('apps: action failed', a.k, e && e.stack ? e.stack : e); errors.push(a.k + ': ' + (e && e.message ? e.message : e)); }
  }
  return errors;
}

// run every app installed in a server for one event. event: { type, server_id, channel_id, message_id, fields: {...} }
export async function runBotsFor(env, D, event) {
  try {
    const installs = await D.all('SELECT i.*, b.id AS bid, s.system_channel FROM bot_installs i JOIN bots b ON b.id=i.bot_id JOIN servers s ON s.id=i.server_id WHERE i.server_id=? AND b.enabled=1 LIMIT 5', event.server_id);
    for (const inst of installs) {
      const bot = await D.first('SELECT * FROM bots WHERE id=?', inst.bid);
      if (!bot || busy(bot.id)) continue;
      try {
        const srv = await D.first('SELECT id, name FROM servers WHERE id=?', event.server_id);
        const ch = event.channel_id ? await D.first('SELECT id, name FROM channels WHERE id=?', event.channel_id) : null;
        const pre = await prepare(env, D, bot, event.server_id, event);
        const run = runBot({ code: bot.code, event, info: { bot: bot.name, server: srv, channel: ch, prefix: '!' }, ...pre });
        const out = [];
        if (run.error) out.push(run.error);
        const bad2 = run.error ? [] : await execActions(env, D, bot, inst, event, run);
        for (const k of Object.keys(run.kv)) {
          if (run.kv[k] === undefined) await D.run('DELETE FROM bot_kv WHERE bot_id=? AND server_id=? AND k=?', bot.id, event.server_id, k);
          else await D.run('INSERT OR REPLACE INTO bot_kv(bot_id,server_id,k,v) VALUES(?,?,?,?)', bot.id, event.server_id, k, JSON.stringify(run.kv[k]));
        }
        for (const name of Object.keys(run.saved)) {
          const n = (await D.first('SELECT COUNT(*) AS n FROM bot_designs WHERE bot_id=?', bot.id)).n;
          const has = await D.first('SELECT 1 AS x FROM bot_designs WHERE bot_id=? AND name=?', bot.id, name);
          if (!has && n >= LIMITS.designs) { bad2.push('save_design: an app can keep up to ' + LIMITS.designs + ' designs!'); continue; }
          await D.run('INSERT INTO bot_designs(bot_id,name,doc,imgs,source,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(bot_id,name) DO UPDATE SET doc=excluded.doc, imgs=excluded.imgs, updated=excluded.updated', bot.id, name, JSON.stringify(run.saved[name].doc), JSON.stringify(run.saved[name].IMG || {}), '', Date.now());
        }
        await logs(D, bot.id, event.server_id, 'error', out.concat(bad2));
        await logs(D, bot.id, event.server_id, 'info', run.logs);
      } catch (e) { console.error('apps: could not run', e && e.stack ? e.stack : e); await logs(D, bot.id, event.server_id, 'error', 'The app could not run: ' + (e && e.message ? e.message : e)).catch(() => {}); }
    }
  } catch (e) { console.error('apps: a run failed', e && e.stack ? e.stack : e); /* an app never breaks the chat */ }
}

// ---------- routes ----------
const botOut = (b, extra = {}) => ({ id: b.id, name: b.name, description: b.description, enabled: !!b.enabled, public: !!b.public, user_id: b.user_id, created: b.created, updated: b.updated, ...extra });
async function ownBot(D, me, id) {
  const b = await D.first('SELECT * FROM bots WHERE id=?', Number(id));
  if (!b || (b.owner_id !== me.id && !(D.siteAdmin === me.id))) bad('That app does not exist!', 404);
  return b;
}
const cleanDesc = (s) => clean(s, 200);
function botCode(code) {
  const c = String(code == null ? '' : code);
  if (c.length > LIMITS.code) bad('That script is too long (the limit is ' + LIMITS.code + ' characters)!');
  return c;
}
function readHeader(code, key) { const m = new RegExp('^\\s*#\\s*@' + key + '[ \\t]*=?[ \\t]*(.*)$', 'im').exec(code); return m ? m[1].trim() : ''; }

async function listBots(x) {
  const { D, me } = x;
  const rows = await D.all('SELECT b.*, (SELECT COUNT(*) FROM bot_installs i WHERE i.bot_id=b.id) AS installs FROM bots b WHERE b.owner_id=? ORDER BY b.id DESC', me.id);
  return json({ bots: rows.map((b) => botOut(b, { installs: b.installs, license: readHeader(b.code, 'license') })), template: NEW_APP, limits: { bots: MAX_BOTS, code: LIMITS.code, actions: LIMITS.actions } });
}
async function createBot(x) {
  const { D, me } = x;
  await rate(D, 'botmake:' + me.id, 20, 3600);
  if ((await D.first('SELECT COUNT(*) AS n FROM bots WHERE owner_id=?', me.id)).n >= MAX_BOTS) bad('You can make up to ' + MAX_BOTS + ' apps!');
  const b = await x.body(80 * 1024);
  const code = botCode(b.code === undefined ? NEW_APP : b.code);
  const name = cleanName(b.name || readHeader(code, 'name') || 'My app', 32) || 'My app';
  const err = checkBot(code);
  if (err) bad('The script has a problem. ' + err);
  const u = await D.first("INSERT INTO users(username, display, pw, color, created, bot) VALUES(?,?,?,?,?,1) RETURNING id", 'app-' + hex(crypto.getRandomValues(new Uint8Array(6))), name, '!', '#2dd4bf', Date.now());
  const row = await D.first('INSERT INTO bots(owner_id,user_id,name,description,code,enabled,public,created,updated) VALUES(?,?,?,?,?,1,0,?,?) RETURNING *', me.id, u.id, name, cleanDesc(b.description || readHeader(code, 'description')), code, Date.now(), Date.now());
  return json({ bot: botOut(row, { code: row.code }) });
}
async function getBot(x, m) {
  const { D, me } = x;
  const b = await ownBot(D, me, m[1]);
  const installs = await D.all('SELECT i.server_id, i.perms, i.created, s.name FROM bot_installs i JOIN servers s ON s.id=i.server_id WHERE i.bot_id=? ORDER BY i.created DESC', b.id);
  const lg = await D.all('SELECT ts, kind, text, server_id FROM bot_logs WHERE bot_id=? ORDER BY id DESC LIMIT 40', b.id);
  const ds = await D.all('SELECT name, updated, length(doc) AS size FROM bot_designs WHERE bot_id=? ORDER BY name', b.id);
  const pr = await D.first('SELECT avatar, color, bio, status_text FROM users WHERE id=?', b.user_id);
  return json({ bot: botOut(b, { code: b.code, license: readHeader(b.code, 'license') }), profile: pr, installs, logs: lg, designs: ds });
}
async function saveBot(x, m) {
  const { D, me } = x;
  const b0 = await ownBot(D, me, m[1]);
  const b = await x.body(80 * 1024);
  const sets = [], vals = [];
  if (b.code !== undefined) { const code = botCode(b.code); const err = checkBot(code); if (err) bad('The script has a problem. ' + err); sets.push('code=?'); vals.push(code); }
  if (b.name !== undefined) { const n = cleanName(b.name, 32); if (!n) bad('An app needs a name!'); sets.push('name=?'); vals.push(n); await D.run('UPDATE users SET display=? WHERE id=?', n, b0.user_id); }
  if (b.description !== undefined) { sets.push('description=?'); vals.push(cleanDesc(b.description)); }
  if (b.enabled !== undefined) { sets.push('enabled=?'); vals.push(b.enabled ? 1 : 0); }
  if (b.public !== undefined) { sets.push('public=?'); vals.push(b.public ? 1 : 0); }
  if (sets.length) { sets.push('updated=?'); vals.push(Date.now()); await D.run(`UPDATE bots SET ${sets.join(', ')} WHERE id=?`, ...vals, b0.id); }
  const row = await D.first('SELECT * FROM bots WHERE id=?', b0.id);
  return json({ bot: botOut(row, { code: row.code }) });
}
async function removeBotFrom(env, D, bot, sid) {
  await D.batch([D.stmt('DELETE FROM members WHERE server_id=? AND user_id=?', sid, bot.user_id), D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=?', sid, bot.user_id), D.stmt('DELETE FROM bot_installs WHERE bot_id=? AND server_id=?', bot.id, sid), D.stmt('DELETE FROM bot_kv WHERE bot_id=? AND server_id=?', bot.id, sid)]);
  await publish(env, await serverMembers(D, sid), 'member_remove', { server_id: sid, user_id: bot.user_id });
}
async function deleteBot(x, m) {
  const { D, me, env } = x;
  const b = await ownBot(D, me, m[1]);
  for (const i of await D.all('SELECT server_id FROM bot_installs WHERE bot_id=?', b.id)) await removeBotFrom(env, D, b, i.server_id);
  await D.batch([D.stmt('DELETE FROM bot_designs WHERE bot_id=?', b.id), D.stmt('DELETE FROM bot_logs WHERE bot_id=?', b.id), D.stmt('DELETE FROM bots WHERE id=?', b.id)]);
  return json({ ok: true });
}
async function installBot(x, m) {
  const { D, me, env } = x;
  const b = await D.first('SELECT * FROM bots WHERE id=?', Number(m[1]));
  if (!b || (b.owner_id !== me.id && !b.public)) bad('That app does not exist!', 404);
  const body = await x.body();
  const sid = Number(body.server_id);
  const st = await standing(D, sid, me.id);
  if (!st) bad('Pick one of your servers!', 404);
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can add apps!');
  if (await D.first('SELECT 1 AS x FROM bot_installs WHERE bot_id=? AND server_id=?', b.id, sid)) bad('That app is already in this server!');
  if ((await D.first('SELECT COUNT(*) AS n FROM bot_installs WHERE server_id=?', sid)).n >= SERVER_BOTS) bad('A server can have up to ' + SERVER_BOTS + ' apps!');
  if (await D.first('SELECT 1 AS x FROM bans WHERE server_id=? AND user_id=?', sid, b.user_id)) bad('That app is banned here!', 403);
  const perms = (Array.isArray(body.perms) ? body.perms : ['send', 'react']).filter((p) => PERMS.includes(p));
  const now = Date.now();
  await D.batch([D.stmt('INSERT OR IGNORE INTO members(server_id,user_id,joined) VALUES(?,?,?)', sid, b.user_id, now), D.stmt('INSERT INTO bot_installs(bot_id,server_id,installed_by,perms,created) VALUES(?,?,?,?,?)', b.id, sid, me.id, perms.join(','), now)]);
  await audit(D, sid, me.id, 'app_add', b.name, perms.join(','));
  const u = (await usersById(D, [b.user_id])).get(b.user_id);
  await publish(env, await serverMembers(D, sid), 'member_add', { server_id: sid, user: { ...brief(u), nick: '', role_ids: [], status: 'online' } });
  return json({ ok: true, perms });
}
async function uninstallBot(x, m) {
  const { D, me, env } = x;
  const b = await D.first('SELECT * FROM bots WHERE id=?', Number(m[1]));
  const sid = Number(m[2]);
  if (!b) bad('That app does not exist!', 404);
  const st = await standing(D, sid, me.id);
  if (!(b.owner_id === me.id || (st && (st.owner || can(st, P.MANAGE_SERVER))))) bad('Only people who manage the server can remove apps!', 403);
  if (!(await D.first('SELECT 1 AS x FROM bot_installs WHERE bot_id=? AND server_id=?', b.id, sid))) bad('That app is not in this server!', 404);
  await removeBotFrom(env, D, b, sid);
  await audit(D, sid, me.id, 'app_remove', b.name);
  return json({ ok: true });
}
async function setPerms(x, m) {
  const { D, me } = x;
  const b = await D.first('SELECT * FROM bots WHERE id=?', Number(m[1]));
  const sid = Number(m[2]);
  const st = await standing(D, sid, me.id);
  if (!b || !st) bad('That app is not in this server!', 404);
  need(st, P.MANAGE_SERVER, 'Only people who manage the server can change what an app may do!');
  const body = await x.body();
  const perms = (Array.isArray(body.perms) ? body.perms : []).filter((p) => PERMS.includes(p));
  // whoever changes the powers becomes the person whose authority a moderating app uses
  const r = await D.run('UPDATE bot_installs SET perms=?, installed_by=? WHERE bot_id=? AND server_id=?', perms.join(','), me.id, b.id, sid);
  void r;
  return json({ ok: true, perms });
}
async function serverBots(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  if (!st) bad('That server does not exist!', 404);
  const rows = await D.all('SELECT b.id, b.name, b.description, b.user_id, i.perms, i.installed_by, i.created, u.display AS owner FROM bot_installs i JOIN bots b ON b.id=i.bot_id LEFT JOIN users u ON u.id=b.owner_id WHERE i.server_id=? ORDER BY i.created', sid);
  return json({ apps: rows, can_manage: !!(st.owner || can(st, P.MANAGE_SERVER)), powers: PERMS });
}
async function publicBots(x) {
  const { D } = x;
  const q = String(x.url.searchParams.get('q') || '').trim().slice(0, 40);
  const rows = await D.all(`SELECT b.id, b.name, b.description, b.user_id, u.display AS owner, (SELECT COUNT(*) FROM bot_installs i WHERE i.bot_id=b.id) AS installs FROM bots b LEFT JOIN users u ON u.id=b.owner_id WHERE b.public=1 AND b.enabled=1 ${q ? "AND (lower(b.name) LIKE ? OR lower(b.description) LIKE ?)" : ''} ORDER BY installs DESC, b.id DESC LIMIT 50`, ...(q ? ['%' + q.toLowerCase() + '%', '%' + q.toLowerCase() + '%'] : []));
  return json({ apps: rows });
}
// run the script on a pretend message and show what it would do, without doing any of it
async function testBot(x, m) {
  const { D, me, env } = x;
  const b = await ownBot(D, me, m[1]);
  await rate(D, 'bottest:' + me.id, 60, 60);
  const body = await x.body(80 * 1024);
  const code = body.code !== undefined ? botCode(body.code) : b.code;
  const type = ['message', 'join', 'reaction'].includes(body.type) ? body.type : 'message';
  const text = clean(body.text || 'hello', 2000);
  const fields = type === 'message' ? { id: 1, content: text, author: me.username, author_name: me.display || me.username, author_id: me.id, channel: 'test', channel_id: 0, mentions: [] }
    : type === 'join' ? { user: me.username, display: me.display || me.username, user_id: me.id }
      : { emoji: text.slice(0, 8), message_id: 1, user: me.username, user_id: me.id, message: '' };
  const event = { type, server_id: 0, channel_id: 0, message_id: type === 'message' ? 1 : 0, fields };
  const pally = {};
  for (const l of linksIn(code + ' ' + text)) { const d = await fetchPally(env, l); if (d) pally[l.id] = d; }
  const designs = {};
  const names = literalsIn(code).slice(0, 30);
  if (names.length) for (const r of await D.all(`SELECT name, doc, imgs FROM bot_designs WHERE bot_id=? AND name IN (${names.map(() => '?').join(',')}) LIMIT 8`, b.id, ...names)) { try { designs[r.name] = { doc: JSON.parse(r.doc), IMG: JSON.parse(r.imgs || '{}') }; } catch (e) { /* skip */ } }
  const recent = type === 'message' ? [{ id: 1, content: text, author: me.username, author_name: me.display || me.username, author_id: me.id, is_bot: false, mine: false }] : [];
  const run = runBot({ code, event, info: { bot: b.name, server: { id: 0, name: 'Test server' }, channel: { id: 0, name: 'test' }, prefix: '!' }, kv: {}, designs, pally, recent });
  const show = run.actions.map((a) => (a.k === 'profile' ? { k: 'profile', note: 'change its profile: ' + ['name', 'bio', 'status', 'color'].filter((f) => a[f] !== undefined).concat(a.avatar === null ? ['remove the picture'] : a.avatar ? ['a new picture'] : []).join(', ') } : a.k === 'design' ? { k: 'design', text: a.text, note: (a.mode === 'link' ? 'a permanent Pally link' : a.mode === 'both' ? 'a PNG picture of a Pally design and its link' : 'a PNG picture of a Pally design') } : { ...a }));
  return json({ error: run.error, actions: show, logs: run.logs, saved: Object.keys(run.saved), kv: run.kv });
}
// the profile of an app, set by hand: name, bio, status, color and picture (a picture arrives as a data address)
async function setProfile(x, m) {
  const { D, me, env } = x;
  const b0 = await ownBot(D, me, m[1]);
  const b = await x.body(400 * 1024);
  const p = {};
  if (b.name !== undefined) p.name = String(b.name);
  if (b.bio !== undefined) p.bio = String(b.bio);
  if (b.status !== undefined) p.status = String(b.status);
  if (b.color !== undefined) p.color = String(b.color);
  if (b.avatar !== undefined) p.pic = b.avatar ? imageFromDataUrl(b.avatar, 256 * 1024).bytes : null;
  try { await applyBotProfile(env, D, b0, p); } catch (e) { if (e && e.message && !e.status) bad(e.message); throw e; }
  const pr = await D.first('SELECT avatar, color, bio, status_text, display FROM users WHERE id=?', b0.user_id);
  return json({ profile: pr });
}
// a permanent view link to one of the app's own saved designs
async function designLink(x, m) {
  const { D, me, env } = x;
  const b = await ownBot(D, me, m[1]);
  await rate(D, 'botlink:' + me.id, 20, 3600);
  const d = await D.first('SELECT doc, imgs FROM bot_designs WHERE bot_id=? AND name=?', b.id, decodeURIComponent(m[2]));
  if (!d) bad('That design does not exist!', 404);
  try { return json({ link: await shareDesign(env, JSON.parse(d.doc), JSON.parse(d.imgs || '{}')) }); } catch (e) { bad(e.message || 'Pally could not keep that design!', 502); }
}
async function deleteDesign(x, m) {
  const { D, me } = x;
  const b = await ownBot(D, me, m[1]);
  await D.run('DELETE FROM bot_designs WHERE bot_id=? AND name=?', b.id, decodeURIComponent(m[2]));
  return json({ ok: true });
}

export const routes20 = [
  ['GET', /^\/api\/bots$/, listBots],
  ['POST', /^\/api\/bots$/, createBot],
  ['GET', /^\/api\/bots\/public$/, publicBots],
  ['GET', /^\/api\/bots\/(\d+)$/, getBot],
  ['PUT', /^\/api\/bots\/(\d+)$/, saveBot],
  ['DELETE', /^\/api\/bots\/(\d+)$/, deleteBot],
  ['POST', /^\/api\/bots\/(\d+)\/install$/, installBot],
  ['DELETE', /^\/api\/bots\/(\d+)\/install\/(\d+)$/, uninstallBot],
  ['PUT', /^\/api\/bots\/(\d+)\/install\/(\d+)$/, setPerms],
  ['POST', /^\/api\/bots\/(\d+)\/test$/, testBot],
  ['PUT', /^\/api\/bots\/(\d+)\/profile$/, setProfile],
  ['GET', /^\/api\/bots\/(\d+)\/designs\/([^/]+)\/link$/, designLink],
  ['DELETE', /^\/api\/bots\/(\d+)\/designs\/([^/]+)$/, deleteDesign],
  ['GET', /^\/api\/servers\/(\d+)\/bots$/, serverBots],
];
void smCan; void SM;
