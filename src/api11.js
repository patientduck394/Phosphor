// Phosphor API, part 11: ink on whiteboard channels. People draw straight on the board; every stroke is saved the moment the pen lifts and everybody who has the board open sees it at once.
// A stroke is { t: ink, c: color, w: width, d: path } (Bitbook's ink format: the path is plain numbers and M, L, Q, l letters).

import { bad, json, rate, can, P } from './lib.js';
import { publish, channelFor, viewers } from './core.js';

export const MAX_STROKES = 1500;
const MAX_D = 24000;
const strokeOut = (r) => ({ id: r.id, channel_id: r.channel_id, author: r.author_id, t: r.t, c: r.c, w: r.w, d: r.d });

// the strokes of a board (the sticky list sends them along with the items)
export async function strokesOf(D, chId) {
  return (await D.all('SELECT * FROM board_strokes WHERE channel_id=? ORDER BY id LIMIT ?', chId, MAX_STROKES)).map(strokeOut);
}

async function addStroke(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'whiteboard') bad('Only whiteboard channels have ink!');
  if (!can(st, P.SEND)) bad('You cannot draw here!', 403);
  await rate(D, 'ink:' + me.id, 400, 60);
  const b = await x.body(40000);
  const t = String(b.t || ''), c = String(b.c || ''), d = String(b.d || ''), w = Number(b.w);
  if (!/^[a-z0-9-]{2,24}$/i.test(t) || (!/^[a-z]{3,12}$/.test(c) && !/^#[0-9a-f]{6}$/i.test(c))) bad('That ink is not known!');
  if (!(w >= 0.5 && w <= 200)) bad('That line is too thick or too thin!');
  if (!d || d.length > MAX_D || !/^[MLQl0-9 .\-]+$/.test(d)) bad('That stroke is not valid!');
  if ((await D.first('SELECT COUNT(*) AS n FROM board_strokes WHERE channel_id=?', ch.id)).n >= MAX_STROKES) bad('This board is full of ink! Erase some strokes first.');
  const row = await D.first('INSERT INTO board_strokes(channel_id,author_id,t,c,w,d,created) VALUES(?,?,?,?,?,?,?) RETURNING *', ch.id, me.id, t, c, Math.round(w * 10) / 10, d, Date.now());
  const out = strokeOut(row);
  await publish(env, await viewers(D, ch), 'stroke_add', { stroke: out });
  return json({ stroke: out });
}

async function deleteStroke(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM board_strokes WHERE id=?', Number(m[1]));
  if (!row) return json({ ok: true });
  const { ch, st } = await channelFor(D, me.id, row.channel_id);
  if (row.author_id !== me.id && !can(st, P.MANAGE_MESSAGES)) bad('You can only erase your own ink!', 403);
  await D.run('DELETE FROM board_strokes WHERE id=?', row.id);
  await publish(env, await viewers(D, ch), 'stroke_del', { id: row.id, channel_id: ch.id });
  return json({ ok: true });
}

async function clearStrokes(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'whiteboard') bad('Only whiteboard channels have ink!');
  if (!can(st, P.MANAGE_MESSAGES)) bad('Only moderators can erase all the ink!', 403);
  await D.run('DELETE FROM board_strokes WHERE channel_id=?', ch.id);
  await publish(env, await viewers(D, ch), 'strokes_clear', { channel_id: ch.id });
  return json({ ok: true });
}

export const routes11 = [
  ['POST', /^\/api\/channels\/(\d+)\/strokes$/, addStroke],
  ['DELETE', /^\/api\/channels\/(\d+)\/strokes$/, clearStrokes],
  ['DELETE', /^\/api\/strokes\/(\d+)$/, deleteStroke],
];
