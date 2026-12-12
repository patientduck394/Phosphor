// BotScript: the language Phosphor Apps (bots) are written in. It is PluginScript (a Python-like language, see pluginscript.js) with the bot functions below.
// A script can only do what it is handed here. It cannot reach the network, the database or other servers by itself. Everything it wants done (send, react, moderate,
// share a design) is written down as an "action" and Phosphor carries the actions out afterwards, checking the app's permissions for each one. Uncopyright.
import './pluginscript.js';

const PS = globalThis.PluginScript;
export const LIMITS = { code: 60000, steps: 400000, actions: 25, kvKeys: 100, kvValue: 4000, designs: 20, designBytes: 1000000, elements: 400, handlers: 6, logs: 20, text: 2000 };
export const PERMS = ['send', 'react', 'moderate', 'designs'];

const PROPS = ['x', 'y', 'w', 'h', 'rot', 'opacity', 'fill', 'stroke', 'sw', 'radius', 'text', 'color', 'size', 'font', 'bold', 'italic', 'underline', 'align', 'ls', 'lh', 'upper', 'name', 'shape'];
const LINK = /#\/[dv]\/([a-f0-9]{16})\.([a-f0-9]{32})/g;
const uid = () => Math.random().toString(36).slice(2, 9);
const isDict = (v) => PS.isDict(v);
const plain = (v, depth = 0) => {          // a script value -> plain JSON
  if (depth > 8) return null;
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.slice(0, 500).map((x) => plain(x, depth + 1));
  if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 200)) { const x = v[k]; if (typeof x !== 'function') o[k] = plain(x, depth + 1); } return o; }
  return null;
};
const toPS = (v, depth = 0) => {           // plain JSON -> a script value (dictionaries without a prototype)
  if (depth > 8 || v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map((x) => toPS(x, depth + 1));
  if (typeof v === 'object') { const d = PS.newDict(); for (const k of Object.keys(v)) d[k] = toPS(v[k], depth + 1); return d; }
  return v;
};
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// the Pally links written anywhere in some text: [{ id, key }]
export function linksIn(text) {
  const out = [], seen = new Set();
  String(text || '').replace(LINK, (m, id, key) => { if (!seen.has(id) && out.length < 4) { seen.add(id); out.push({ id, key }); } return m; });
  return out;
}
// the string literals of a script (the names of designs it asks for)
export function literalsIn(code) {
  const out = new Set();
  String(code || '').replace(/"([^"\n]{1,40})"|'([^'\n]{1,40})'/g, (m, a, b) => { out.add(a || b); return m; });
  return [...out].slice(0, 80);
}

/* run one event through a bot.
   input:  { code, event: { type: 'message'|'join'|'reaction'|'start', ...fields }, info: { bot, server, channel, prefix }, kv, designs, pally }
   output: { actions, kv (the changed keys), saved (designs the script saved), logs, error } */
export function runBot(input) {
  const { code, event, info } = input;
  const kv = JSON.parse(JSON.stringify(input.kv || {}));
  const dirty = new Set(), saved = {}, logs = [], actions = [], handlers = [];
  let root = null, n = 0, error = '';

  const ref = () => '~' + (++n);
  const push = (a) => { if (actions.length >= LIMITS.actions) throw new Error('A bot can do up to ' + LIMITS.actions + ' things per event!'); actions.push(a); return a; };
  // keyword arguments (send("x", channel="y")) arrive as one plain object at the end; a script's own dictionaries have no prototype, so the two never get mixed up
  const kwargs = (args) => { const last = args[args.length - 1]; if (args.length && last && typeof last === 'object' && !Array.isArray(last) && Object.getPrototypeOf(last) === Object.prototype) return [args.slice(0, -1), last]; return [args, {}]; };
  const arg = (args, i, name, dflt) => { const [pos, kw] = kwargs(args); if (kw[name] !== undefined) return kw[name]; return pos[i] !== undefined ? pos[i] : dflt; };
  // no message given: the message that set the bot off. last_message is the list of the newest messages (newest first), so a list or a message from it means its first message
  const refOf = (v) => (Array.isArray(v) ? (v.length ? refOf(v[0]) : undefined) : (v && typeof v === 'object' ? v.id : v));
  const target = (v, own) => {
    if (own && (v === undefined || v === null)) { const mine = recent.find((r) => r.mine); return mine ? mine.id : undefined; }
    const r = refOf(v);
    return r === undefined || r === null ? event.message_id : r;
  };
  // the newest messages of the channel, newest first. A message the bot sends gets added at the front straight away
  const recent = (input.recent || []).slice(0, 10).map((r) => ({ ...r, mine: !!r.mine }));
  const showRecent = () => { if (root) root.vars.last_message = recent.map((r) => toPS(r)); };
  const addRecent = (ref, text) => { recent.unshift({ id: ref, content: clip(text, LIMITS.text), author: info.bot, author_name: info.bot, author_id: 0, is_bot: true, mine: true }); if (recent.length > 10) recent.pop(); showRecent(); };

  const g = {};
  g.bot = toPS({ name: info.bot });
  g.server = toPS({ id: info.server.id, name: info.server.name });
  g.channel = toPS({ id: info.channel ? info.channel.id : 0, name: info.channel ? info.channel.name : '' });
  g.last_message = [];

  // ---- messages ----
  const sendLike = (k, extra) => (...a) => {
    const text = clip(arg(a, 0, 'text', ''), LIMITS.text);
    if (!text.trim()) throw new Error('There is nothing to send!');
    const r = push({ k, ref: ref(), text, channel: arg(a, 1, 'channel', null), ...extra });
    addRecent(r.ref, text);
    return r.ref;
  };
  g.send = sendLike('send', {});
  g.reply = (...a) => {
    if (!event.message_id) throw new Error('There is no message to reply to here!');
    const text = clip(arg(a, 0, 'text', ''), LIMITS.text);
    if (!text.trim()) throw new Error('There is nothing to send!');
    const r = push({ k: 'send', ref: ref(), text, reply_to: event.message_id, channel: null });
    addRecent(r.ref, text);
    return r.ref;
  };
  g.edit = (...a) => { push({ k: 'edit', target: target(arg(a, 0, 'message', undefined), true), text: clip(arg(a, 1, 'text', ''), LIMITS.text) }); return null; };
  g.delete = (...a) => { push({ k: 'delete', target: target(arg(a, 0, 'message', undefined)) }); return null; };
  g.react = (...a) => { push({ k: 'react', emoji: clip(arg(a, 0, 'emoji', ''), 40), target: target(arg(a, 1, 'message', undefined)), on: true }); return null; };
  g.unreact = (...a) => { push({ k: 'react', emoji: clip(arg(a, 0, 'emoji', ''), 40), target: target(arg(a, 1, 'message', undefined)), on: false }); return null; };
  g.pin = (...a) => { push({ k: 'pin', target: target(arg(a, 0, 'message', undefined)), on: true }); return null; };
  g.unpin = (...a) => { push({ k: 'pin', target: target(arg(a, 0, 'message', undefined)), on: false }); return null; };
  g.mention = (u) => '@' + String(u == null ? '' : u).replace(/^@/, '');

  // ---- the app's own profile (shows in every server it is in) ----
  const profileAction = (patch) => {
    const last = actions[actions.length - 1];
    if (last && last.k === 'profile') { Object.assign(last, patch); return null; }   // several changes in a row are one action
    push({ k: 'profile', ...patch }); return null;
  };
  g.set_name = (n) => profileAction({ name: clip(n, 32) });
  g.set_bio = (t) => profileAction({ bio: clip(t, 300) });
  g.set_status = (t) => profileAction({ status: clip(t, 100) });
  g.set_color = (c) => profileAction({ color: clip(c, 9) });
  g.set_profile = (...a) => { const [, kw] = kwargs(a); const p = {}; if (kw.name !== undefined) p.name = clip(kw.name, 32); if (kw.bio !== undefined) p.bio = clip(kw.bio, 300); if (kw.status !== undefined) p.status = clip(kw.status, 100); if (kw.color !== undefined) p.color = clip(kw.color, 9); return profileAction(p); };
  g.set_avatar = (d) => { if (!d || !d.__entry) throw new Error('set_avatar needs a design (a square one looks best)!'); checkDoc(d.__entry.doc); return profileAction({ avatar: { doc: JSON.parse(JSON.stringify(d.__entry.doc)), IMG: d.__entry.IMG, page: d.__entry.page || 0 } }); };
  g.remove_avatar = () => profileAction({ avatar: null });

  // ---- moderation ----
  g.timeout = (...a) => { push({ k: 'timeout', user: arg(a, 0, 'user', ''), seconds: Number(arg(a, 1, 'seconds', 60)) || 60, reason: clip(arg(a, 2, 'reason', ''), 200) }); return null; };
  g.untimeout = (...a) => { push({ k: 'timeout', user: arg(a, 0, 'user', ''), seconds: 0, reason: '' }); return null; };
  g.kick = (...a) => { push({ k: 'kick', user: arg(a, 0, 'user', ''), reason: clip(arg(a, 1, 'reason', ''), 200) }); return null; };
  g.ban = (...a) => { push({ k: 'ban', user: arg(a, 0, 'user', ''), reason: clip(arg(a, 1, 'reason', ''), 200) }); return null; };
  g.warn = (...a) => { push({ k: 'warn', user: arg(a, 0, 'user', ''), reason: clip(arg(a, 1, 'reason', ''), 200) }); return null; };

  // ---- what the bot remembers (per server) ----
  const keyOf = (k) => clip(k, 60);
  g.store_get = (...a) => { const k = keyOf(a[0]); return Object.prototype.hasOwnProperty.call(kv, k) ? toPS(kv[k]) : (a[1] === undefined ? null : a[1]); };
  g.store_set = (...a) => {
    const k = keyOf(a[0]), v = plain(a[1]);
    if (JSON.stringify(v).length > LIMITS.kvValue) throw new Error('That value is too big to remember (the limit is ' + LIMITS.kvValue + ' characters)!');
    if (!(k in kv) && Object.keys(kv).length >= LIMITS.kvKeys) throw new Error('A bot can remember up to ' + LIMITS.kvKeys + ' things per server!');
    kv[k] = v; dirty.add(k); return null;
  };
  g.store_remove = (k) => { k = keyOf(k); delete kv[k]; dirty.add(k); return null; };
  g.store_keys = () => Object.keys(kv);
  g.store_add = (...a) => { const k = keyOf(a[0]), cur = Number(kv[k]) || 0, v = cur + (a[1] === undefined ? 1 : Number(a[1]) || 0); kv[k] = v; dirty.add(k); return v; };

  // ---- small helpers ----
  g.random = () => Math.random();
  g.randint = (a, b) => { a = Math.ceil(Number(a)); b = Math.floor(Number(b)); if (!(b >= a)) throw new Error('randint needs a low and a high number!'); return a + Math.floor(Math.random() * (b - a + 1)); };
  g.choice = (l) => { if (!Array.isArray(l) || !l.length) throw new Error('choice needs a list with something in it!'); return l[Math.floor(Math.random() * l.length)]; };
  g.shuffle = (l) => { const c = l.slice(); for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; };
  g.now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  g.today = () => new Date().toISOString().slice(0, 10);
  g.timestamp = () => Math.floor(Date.now() / 1000);
  g.log = (...a) => { if (logs.length < LIMITS.logs) logs.push(clip(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(plain(x)))).join(' '), 300)); return null; };

  // ---- triggers: @tr("hello"), @tr("!roll", mode="starts"), @cmd("roll"), @on("join") ----
  const register = (h) => (f) => { handlers.push({ ...h, fn: f }); return f; };
  g.tr = (...a) => {
    const [pos, kw] = kwargs(a);
    const pat = kw.pattern !== undefined ? kw.pattern : pos[0];
    const list = (Array.isArray(pat) ? pat : [pat]).map((s) => clip(s, 100)).filter((s) => s.length);
    if (!list.length) throw new Error('tr needs the words to look for!');
    const mode = String(kw.mode || pos[1] || 'contains').toLowerCase();
    if (!['contains', 'starts', 'ends', 'exact', 'word'].includes(mode)) throw new Error('tr mode is one of contains, starts, ends, exact, word!');
    return register({ kind: 'tr', list, mode, nocase: kw.case !== true, channel: kw.channel ? String(kw.channel) : '' });
  };
  g.cmd = (...a) => {
    const [pos, kw] = kwargs(a);
    const name = clip(kw.name !== undefined ? kw.name : pos[0], 40).replace(/^[!/]/, '');
    if (!name) throw new Error('cmd needs a name!');
    return register({ kind: 'cmd', name: name.toLowerCase() });
  };
  g.on = (...a) => {
    const ev = String(a[0] || '').toLowerCase();
    if (!['message', 'join', 'reaction', 'start'].includes(ev)) throw new Error('on() takes message, join, reaction or start!');
    return register({ kind: 'on', ev });
  };

  // ---- Pally designs ----
  const checkDoc = (d) => {
    const bytes = JSON.stringify(d).length;
    if (bytes > LIMITS.designBytes) throw new Error('That design is too big for a bot (the limit is 1 MB)!');
  };
  const pageOf = (e) => { const p = e.doc.pages[Math.max(0, Math.min(e.doc.pages.length - 1, e.page))]; return p; };
  const findEl = (e, ref) => {
    const els = pageOf(e).els;
    if (ref && typeof ref === 'object' && ref.id) ref = ref.id;
    return els.find((x) => x.id === ref) || els.find((x) => x.name && x.name === ref) || null;
  };
  const cleanProps = (o) => {
    const out = {};
    for (const k of Object.keys(o || {})) {
      if (!PROPS.includes(k)) throw new Error('"' + k + '" is not something a bot can change on a design element!');
      let v = o[k];
      if (typeof v === 'function' || (v && typeof v === 'object')) throw new Error('"' + k + '" needs a number, a word, or yes/no!');
      if (typeof v === 'string') v = clip(v, 2000);
      out[k] = v;
    }
    return out;
  };
  const baseEl = (o) => Object.assign({ id: uid(), x: 0, y: 0, w: 100, h: 100, rot: 0, opacity: 1 }, o);
  const mkHandle = (entry, name) => {
    const e = { doc: entry.doc, IMG: entry.IMG || {}, page: 0 };
    const h = PS.newDict();
    h.name = name || '';
    h.size = () => { const p = pageOf(e); return [p.w, p.h]; };
    h.use_page = (i) => { e.page = Math.max(0, Math.min(e.doc.pages.length - 1, Number(i) || 0)); return null; };
    h.page_count = () => e.doc.pages.length;
    h.background = (c) => { pageOf(e).bg = { t: 'solid', c: clip(c, 40) }; return null; };
    h.elements = () => pageOf(e).els.map((x) => toPS(x));
    h.find = (ref) => { const x = findEl(e, ref); return x ? toPS(x) : null; };
    h.edit = (...a) => { const [pos, kw] = kwargs(a); const x = findEl(e, pos[0]); if (!x) throw new Error('I could not find that element on the design!'); Object.assign(x, cleanProps(kw)); checkDoc(e.doc); return null; };
    h.set_text = (ref, text) => { const x = findEl(e, ref); if (!x) throw new Error('I could not find that element on the design!'); x.text = clip(text, 2000); return null; };
    h.add_shape = (...a) => {
      const [pos, kw] = kwargs(a), p = pageOf(e);
      if (p.els.length >= LIMITS.elements) throw new Error('A design a bot edits can hold up to ' + LIMITS.elements + ' elements!');
      const el = baseEl({ type: 'shape', shape: clip(pos[0] || 'rect', 20), x: Number(pos[1]) || 0, y: Number(pos[2]) || 0, w: Number(pos[3]) || 200, h: Number(pos[4]) || Number(pos[3]) || 200, fill: pos[5] === undefined ? '#ff8a1f' : clip(pos[5], 40), stroke: null, sw: 0, radius: 0 }, cleanProps(kw));
      p.els.push(el); checkDoc(e.doc); return toPS(el);
    };
    h.add_text = (...a) => {
      const [pos, kw] = kwargs(a), p = pageOf(e);
      if (p.els.length >= LIMITS.elements) throw new Error('A design a bot edits can hold up to ' + LIMITS.elements + ' elements!');
      const size = Number(pos[4]) || 48;
      const el = baseEl({ type: 'text', text: clip(pos[0], 2000), x: Number(pos[1]) || 0, y: Number(pos[2]) || 0, w: Number(pos[3]) || 600, h: size * 1.3, font: 'Inter', size, bold: false, italic: false, underline: false, align: 'left', color: '#14161f', ls: 0, lh: 1.2, upper: false }, cleanProps(kw));
      p.els.push(el); checkDoc(e.doc); return toPS(el);
    };
    h.remove = (ref) => { const p = pageOf(e), x = findEl(e, ref); if (x) p.els = p.els.filter((y) => y !== x); return null; };
    h.copy = () => mkHandle({ doc: JSON.parse(JSON.stringify(e.doc)), IMG: e.IMG }, name);
    Object.defineProperty(h, '__entry', { value: e, enumerable: false });
    return h;
  };
  g.new_design = (...a) => {
    const w = Math.max(50, Math.min(4000, Number(arg(a, 0, 'w', 1000)) || 1000)), hh = Math.max(50, Math.min(4000, Number(arg(a, 1, 'h', 1000)) || 1000));
    const bg = clip(arg(a, 2, 'background', '#ffffff'), 40);
    return mkHandle({ doc: { pages: [{ id: uid(), w, h: hh, bg: { t: 'solid', c: bg }, els: [] }], cur: 0 }, IMG: {} }, '');
  };
  g.load_design = (link) => {      // a private copy of the design at a Pally view link (the link has to be in the script or in the message)
    const m = /#\/[dv]\/([a-f0-9]{16})\.([a-f0-9]{32})/.exec(String(link || ''));
    if (!m) throw new Error('That is not a Pally design link!');
    const src = (input.pally || {})[m[1]];
    if (!src) throw new Error('I could not read that design. Write the link in the script, or send it in the message!');
    return mkHandle({ doc: JSON.parse(JSON.stringify(src.doc)), IMG: src.IMG || {} }, '');
  };
  g.my_design = (name) => {         // one of the bot's own saved designs, by name (the name has to be written in the script)
    const src = (input.designs || {})[String(name)];
    return src ? mkHandle({ doc: JSON.parse(JSON.stringify(src.doc)), IMG: src.IMG || {} }, String(name)) : null;
  };
  g.save_design = (d, name) => {
    if (!d || !d.__entry) throw new Error('save_design needs a design!');
    name = clip(name || d.name, 40).trim();
    if (!name) throw new Error('A saved design needs a name!');
    if (Object.keys(saved).length >= 5) throw new Error('A bot can save up to 5 designs per event!');
    checkDoc(d.__entry.doc);
    saved[name] = { doc: JSON.parse(JSON.stringify(d.__entry.doc)), IMG: d.__entry.IMG };
    d.name = name; return null;
  };
  // send_design(d, text="") posts the design as a PNG picture. mode="link" posts a permanent Pally view link instead, mode="both" posts the picture and the link
  const sendDesign = (d, text, channel, mode) => {
    if (!d || !d.__entry) throw new Error('send_design needs a design!');
    mode = String(mode || 'image').toLowerCase();
    if (!['image', 'link', 'both'].includes(mode)) throw new Error('mode is one of image, link or both!');
    checkDoc(d.__entry.doc);
    const r = push({ k: 'design', ref: ref(), mode, page: d.__entry.page || 0, doc: JSON.parse(JSON.stringify(d.__entry.doc)), IMG: d.__entry.IMG, text: clip(text || '', 1500), channel: channel === undefined ? null : channel });
    addRecent(r.ref, r.text || 'A Pally design');
    return r.ref;
  };
  g.send_design = (...a) => { const [pos, kw] = kwargs(a); return sendDesign(pos[0], kw.text !== undefined ? kw.text : pos[1], kw.channel, kw.mode); };
  g.send_design_link = (...a) => { const [pos, kw] = kwargs(a); return sendDesign(pos[0], kw.text !== undefined ? kw.text : pos[1], kw.channel, 'link'); };

  // ---- run the script, then the handlers that match ----
  try {
    PS.run(String(code), g, { maxSteps: LIMITS.steps, print: (s) => g.log(s), onScope: (s) => { root = s; showRecent(); } });
    const callH = (h, arg1) => {
      const fn = h.fn, needs = fn && fn.psNode && fn.psNode.params ? fn.psNode.params.length : 1;
      fn(...(needs ? [arg1] : []));
    };
    const ev = event;
    const mk = () => toPS(ev.fields || {});
    let ran = 0;
    for (const h of handlers) {
      if (ran >= LIMITS.handlers) break;
      if (ev.type === 'message') {
        const text = String(ev.fields.content || '');
        const low = text.toLowerCase();
        let hit = null, args = null;
        if (h.kind === 'on' && h.ev === 'message') hit = '';
        else if (h.kind === 'tr') {
          if (h.channel && h.channel.toLowerCase() !== String(info.channel ? info.channel.name : '').toLowerCase()) continue;
          for (const p of h.list) {
            const a = h.nocase ? low : text, q = h.nocase ? p.toLowerCase() : p;
            const ok = h.mode === 'contains' ? a.includes(q) : h.mode === 'starts' ? a.trimStart().startsWith(q) : h.mode === 'ends' ? a.trimEnd().endsWith(q) : h.mode === 'exact' ? a.trim() === q : new RegExp('(^|[^\\p{L}\\p{N}_])' + escRe(q) + '($|[^\\p{L}\\p{N}_])', 'u').test(a);
            if (ok) { hit = p; break; }
          }
        } else if (h.kind === 'cmd') {
          const m = new RegExp('^\\s*' + escRe(info.prefix || '!') + escRe(h.name) + '(?:\\s+([\\s\\S]*))?$', 'i').exec(text);
          if (m) { hit = h.name; args = (m[1] || '').trim(); }
        }
        if (hit === null) continue;
        const f = mk();
        f.match = hit;
        if (args !== null) { f.rest = args; f.args = args ? args.split(/\s+/).slice(0, 30) : []; }
        callH(h, f); ran++;
      } else if (h.kind === 'on' && h.ev === ev.type) { callH(h, mk()); ran++; }
    }
  } catch (e) {
    error = (e && e.line ? 'Line ' + e.line + ': ' : '') + String(e && e.message ? e.message : e);
  }
  const changed = {};
  for (const k of dirty) changed[k] = Object.prototype.hasOwnProperty.call(kv, k) ? kv[k] : undefined;
  return { actions, kv: changed, saved, logs, error };
}

// does a script even parse? (for the editor's Save button)
export function checkBot(code) {
  try { PS.parse(String(code)); return ''; } catch (e) { return (e && e.line ? 'Line ' + e.line + ': ' : '') + String(e && e.message ? e.message : e); }
}
