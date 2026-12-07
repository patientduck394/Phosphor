// Phosphor API, part 18: the Message Notebook. Little Keydown notes that belong to you (not to a channel), so they follow you everywhere and sync between your devices.
import { bad, json } from './lib.js';
import { publish } from './core.js';

const MAX_NOTES = 120, MAX_LEN = 20000, COLORS = ['', 'yellow', 'orange', 'pink', 'purple', 'blue', 'teal', 'green'];
const row = (r) => ({ id: r.id, body: r.body, pinned: !!r.pinned, color: r.color || '', created: r.created, updated: r.updated });

async function list(x) {
  const { D, me } = x;
  const rows = await D.all('SELECT * FROM notebook WHERE user_id=? ORDER BY pinned DESC, updated DESC, id DESC', me.id);
  return json({ notes: rows.map(row), max: MAX_NOTES, limit: MAX_LEN });
}
const tell = (x, b, extra) => publish(x.env, [x.me.id], 'notebook', { from: String((b && b.from) || '').slice(0, 24), ...extra });

async function add(x) {
  const { D, me } = x;
  const b = await x.body();
  const n = (await D.first('SELECT COUNT(*) AS n FROM notebook WHERE user_id=?', me.id)).n;
  if (n >= MAX_NOTES) bad('Your notebook holds ' + MAX_NOTES + ' notes! Delete one first.');
  const body = String(b.body || '').slice(0, MAX_LEN), now = Date.now();
  const color = COLORS.includes(b.color) ? b.color : '';
  const r = await D.run('INSERT INTO notebook(user_id,body,pinned,color,created,updated) VALUES(?,?,?,?,?,?)', me.id, body, b.pinned ? 1 : 0, color, now, now);
  const id = r && r.meta && r.meta.last_row_id != null ? r.meta.last_row_id : (await D.first('SELECT MAX(id) AS i FROM notebook WHERE user_id=?', me.id)).i;
  const note = await D.first('SELECT * FROM notebook WHERE id=?', id);
  await tell(x, b, { id });
  return json({ note: row(note) });
}
async function patch(x, m) {
  const { D, me } = x;
  const b = await x.body();
  const cur = await D.first('SELECT * FROM notebook WHERE id=? AND user_id=?', Number(m[1]), me.id);
  if (!cur) bad('That note is gone!', 404);
  const body = b.body === undefined ? cur.body : String(b.body).slice(0, MAX_LEN);
  const pinned = b.pinned === undefined ? cur.pinned : b.pinned ? 1 : 0;
  const color = b.color === undefined ? cur.color : COLORS.includes(b.color) ? b.color : cur.color;
  const bodyChanged = body !== cur.body;
  await D.run('UPDATE notebook SET body=?, pinned=?, color=?, updated=? WHERE id=?', body, pinned, color, bodyChanged ? Date.now() : cur.updated, cur.id);
  await tell(x, b, { id: cur.id });
  return json({ note: row(await D.first('SELECT * FROM notebook WHERE id=?', cur.id)) });
}
async function del(x, m) {
  const { D, me } = x;
  let b = {};
  try { b = await x.body(); } catch (e) { /* no body */ }
  await D.run('DELETE FROM notebook WHERE id=? AND user_id=?', Number(m[1]), me.id);
  await tell(x, b, { id: Number(m[1]), gone: true });
  return json({ ok: true });
}

export const routes18 = [
  ['GET', /^\/api\/notebook$/, list],
  ['POST', /^\/api\/notebook$/, add],
  ['PATCH', /^\/api\/notebook\/(\d+)$/, patch],
  ['DELETE', /^\/api\/notebook\/(\d+)$/, del],
];
