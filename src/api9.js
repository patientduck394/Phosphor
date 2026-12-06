// Phosphor API, part 9: the server Soundboard. People with the "Manage emojis" power add short sounds to a server; anyone in one of its voice channels
// can play one and everybody in that call hears it (the sound is sent to each person's browser, not through the microphones).

import { bad, json, clean, cleanName, rate, standing, need, P, saveBlob, dropBlob } from './lib.js';
import { publish, brief, usersById, serverMembers } from './core.js';

const MAX_SOUNDS = 30;
const MAX_BYTES = 600 * 1024;
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
// only real audio files: the first bytes have to say so
function sniffAudio(b) {
  const s4 = String.fromCharCode(...b.subarray(0, 4));
  if (s4 === 'OggS') return 'audio/ogg';
  if (s4 === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WAVE') return 'audio/wav';
  if (s4 === 'fLaC') return 'audio/flac';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') return 'audio/mp4';
  if (s4.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}
const out = (r, users) => ({ id: r.id, server_id: r.server_id, name: r.name, emoji: r.emoji, blob_id: r.blob_id, owner: brief(users.get(r.owner_id)) || { id: r.owner_id, display: 'Someone' } });

async function listSounds(x, m) {
  const { D, me } = x;
  const sid = Number(m[1]);
  if (!(await standing(D, sid, me.id))) bad('You are not in this server!', 403);
  const rows = await D.all('SELECT * FROM sounds WHERE server_id=? ORDER BY name COLLATE NOCASE', sid);
  const users = await usersById(D, rows.map((r) => r.owner_id));
  return json({ sounds: rows.map((r) => out(r, users)) });
}
async function addSound(x, m) {
  const { D, me, env } = x;
  const sid = Number(m[1]);
  const st = await standing(D, sid, me.id);
  need(st, P.MANAGE_EMOJIS, 'You need to be able to manage emojis to add sounds!');
  await rate(D, 'snda:' + me.id, 10, 600);
  const b = await x.body(900 * 1024);
  const name = cleanName(b.name, 32);
  if (name.length < 2) bad('Give the sound a name!');
  const emoji = clean(b.emoji || '🔊', 8).trim() || '🔊';
  const dm = /^data:audio\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(String(b.data || ''));
  if (!dm) bad('Pick an audio file (MP3, WAV, OGG, M4A...)!');
  const bytes = fromB64(dm[1]);
  if (bytes.length > MAX_BYTES) bad('That sound is too long: keep it under ' + Math.round(MAX_BYTES / 1024) + ' KB (a few seconds)!', 413);
  const mime = sniffAudio(bytes);
  if (!mime) bad('That file is not really an audio file!');
  if ((await D.first('SELECT COUNT(*) AS n FROM sounds WHERE server_id=?', sid)).n >= MAX_SOUNDS) bad('A server can have up to ' + MAX_SOUNDS + ' sounds!');
  const blob = await saveBlob(D, { kind: 'sound', mime, name, owner: me.id, bytes });
  const row = await D.first('INSERT INTO sounds(server_id,name,emoji,blob_id,owner_id,created) VALUES(?,?,?,?,?,?) RETURNING *', sid, name, emoji, blob, me.id, Date.now());
  await publish(env, await serverMembers(D, sid), 'sounds_update', { server_id: sid });
  return json({ sound: out(row, new Map([[me.id, me]])) });
}
async function deleteSound(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM sounds WHERE id=?', Number(m[1]));
  if (!row) bad('That sound is gone!', 404);
  const st = await standing(D, row.server_id, me.id);
  if (row.owner_id !== me.id) need(st, P.MANAGE_EMOJIS, 'You need to be able to manage emojis to remove sounds!');
  await D.run('DELETE FROM sounds WHERE id=?', row.id);
  await dropBlob(D, row.blob_id);
  await publish(env, await serverMembers(D, row.server_id), 'sounds_update', { server_id: row.server_id });
  return json({ ok: true });
}
async function playSound(x, m) {
  const { D, me, env } = x;
  const row = await D.first('SELECT * FROM sounds WHERE id=?', Number(m[1]));
  if (!row) bad('That sound is gone!', 404);
  const here = await D.first('SELECT channel_id, server_id, deaf FROM voice_states WHERE user_id=?', me.id);
  if (!here || here.server_id !== row.server_id) bad('Join a voice channel of this server to play its sounds!', 403);
  await rate(D, 'sndp:' + me.id, 8, 20);
  const people = (await D.all('SELECT user_id FROM voice_states WHERE channel_id=?', here.channel_id)).map((r) => r.user_id);
  await publish(env, people, 'sound_play', { channel_id: here.channel_id, server_id: row.server_id, user: brief(me), sound: { id: row.id, name: row.name, emoji: row.emoji, blob_id: row.blob_id } });
  return json({ ok: true });
}

export const routes9 = [
  ['GET', /^\/api\/servers\/(\d+)\/sounds$/, listSounds],
  ['POST', /^\/api\/servers\/(\d+)\/sounds$/, addSound],
  ['DELETE', /^\/api\/sounds\/(\d+)$/, deleteSound],
  ['POST', /^\/api\/sounds\/(\d+)\/play$/, playSound],
];
