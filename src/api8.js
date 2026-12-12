// Phosphor API, part 8: posts in Forum and Gallery channels. A post is a thread (a channel of type 'thread' under the forum or gallery) whose first
// message is the post itself: a Forum post has a title and words, a Gallery post has a title and a picture (and maybe a caption). Replies and comments are
// the thread's messages, so everything threads already do (reactions, replies, edits, deleting, mentions) works in posts too.

import { bad, json, clean, cleanName, rate, need, inList, P } from './lib.js';
import { automodCheck } from './api.js';
import { setPostTags } from './api15.js';
import { publish, brief, usersById, channelFor, viewers, hydrate, channelOut } from './core.js';

const POSTABLE = ['forum', 'gallery'];

async function listPosts(x, m) {
  const { D, me } = x;
  const { ch } = await channelFor(D, me.id, Number(m[1]));
  if (!POSTABLE.includes(ch.type)) bad('This channel does not have posts!');
  const q = clean(new URL(x.req.url).searchParams.get('q') || '', 60).trim().toLowerCase();
  const rows = await D.all(`SELECT c.id, c.name, c.owner_id, c.created, c.last_message,
      (SELECT content FROM messages m WHERE m.channel_id=c.id ORDER BY m.id LIMIT 1) AS body,
      (SELECT COUNT(*) FROM messages m WHERE m.channel_id=c.id) AS n,
      (SELECT created FROM messages m WHERE m.id=c.last_message) AS last_at,
      (SELECT mf.blob_id FROM msg_files mf WHERE mf.message_id=(SELECT MIN(id) FROM messages m WHERE m.channel_id=c.id) AND mf.mime LIKE 'image/%' LIMIT 1) AS cover,
      (SELECT mf.blob_id FROM msg_files mf WHERE mf.message_id=(SELECT MIN(id) FROM messages m WHERE m.channel_id=c.id) AND mf.mime LIKE 'audio/%' LIMIT 1) AS audio,
      (SELECT mf.name FROM msg_files mf WHERE mf.message_id=(SELECT MIN(id) FROM messages m WHERE m.channel_id=c.id) AND mf.mime LIKE 'audio/%' LIMIT 1) AS audio_name
    FROM channels c WHERE c.parent_id=? AND c.type='thread' ORDER BY c.last_message DESC LIMIT 150`, ch.id);
  const users = await usersById(D, rows.map((r) => r.owner_id));
  const tagOf = new Map(); if (rows.length) for (const t of await D.all(`SELECT l.thread_id, t.id, t.name, t.color, t.filter_only FROM post_tag_links l JOIN post_tags t ON t.id=l.tag_id WHERE l.thread_id IN (${inList(rows.length)}) ORDER BY t.position, t.id`, ...rows.map((r) => r.id))) { if (!tagOf.has(t.thread_id)) tagOf.set(t.thread_id, []); tagOf.get(t.thread_id).push({ id: t.id, name: t.name, color: t.color, filter_only: !!t.filter_only }); }
  const wantTag = Number(new URL(x.req.url).searchParams.get('tag')) || 0;
  const posts = rows
    // "filter only" tags: a post wearing one is left out of All and only shows when that tag is the one you filter by
    .filter((r) => (wantTag ? (tagOf.get(r.id) || []).some((t) => t.id === wantTag) : !(tagOf.get(r.id) || []).some((t) => t.filter_only)))
    .filter((r) => !q || (r.name + ' ' + (r.body || '')).toLowerCase().includes(q))
    .map((r) => ({ id: r.id, title: r.name, author: brief(users.get(r.owner_id)) || { id: r.owner_id, display: 'Someone' }, created: r.created, last_at: r.last_at || r.created, replies: Math.max(0, (r.n || 1) - 1), preview: String(r.body || '').slice(0, 220), cover: r.cover || null, audio: r.audio || null, audio_name: r.audio_name || '', tags: tagOf.get(r.id) || [] }));
  return json({ posts });
}

async function createPost(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (!POSTABLE.includes(ch.type)) bad('This channel does not have posts!');
  need(st, P.SEND, 'You cannot post here!');
  if (ch.locked && !(st.owner || (st.perms & P.MANAGE_MESSAGES))) bad('This channel is locked right now!', 403);
  if (st.timeout > Date.now()) bad('You are in a time-out right now!', 403);
  await rate(D, 'post:' + me.id, 8, 600);
  const b = await x.body();
  const title = cleanName(b.title, 100);
  if (title.length < 2) bad('Give your post a title!');
  const content = clean(b.content, 20000).trim();
  const fileIds = (Array.isArray(b.files) ? b.files : []).map(Number).filter(Boolean).slice(0, 6);
  await automodCheck(D, ch, st, me, title + '\n' + content);
  if (ch.type === 'gallery' && !fileIds.length) bad('A gallery post needs a picture or an audio clip!');
  if (!content && !fileIds.length) bad('Write something for your post!');
  if (fileIds.length) need(st, P.ATTACH, 'You cannot attach files here!');
  const files = [];
  for (const id of fileIds) {
    const f = await D.first("SELECT id, mime, name, size FROM blobs WHERE id=? AND owner=? AND kind='file' AND ready=1", id, me.id);
    if (!f) bad('One of the files is not yours or is gone!');
    if (await D.first('SELECT 1 AS x FROM msg_files WHERE blob_id=?', id)) bad('That file was already sent!');
    files.push(f);
  }
  if (ch.type === 'gallery') {
    // a picture, or an audio clip (which can have a cover picture as its second file)
    const first = files[0].mime;
    if (!/^image\//.test(first) && !/^audio\//.test(first)) bad('A gallery post needs a picture or an audio clip first!');
    if (/^audio\//.test(first) && files[1] && !/^image\//.test(files[1].mime)) bad('The cover of an audio post must be a picture!');
  }
  const now = Date.now();
  const th = await D.first('INSERT INTO channels(server_id,type,name,category,position,roles,users,parent_id,owner_id,created) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING *', ch.server_id, 'thread', title, '', 0, ch.roles, ch.users || null, ch.id, me.id, now);
  const row = await D.first("INSERT INTO messages(channel_id, author_id, content, created, mentions) VALUES(?,?,?,?,?) RETURNING *", th.id, me.id, content, now, JSON.stringify({ users: [], roles: [], everyone: false }));
  for (const f of files) await D.run('INSERT INTO msg_files(message_id,blob_id,name,mime,size) VALUES(?,?,?,?,?)', row.id, f.id, f.name, f.mime, f.size);
  await D.run('UPDATE channels SET last_message=? WHERE id=?', row.id, th.id);
  await D.run('INSERT INTO reads(user_id,channel_id,last_id,mentions) VALUES(?,?,?,0) ON CONFLICT(user_id,channel_id) DO UPDATE SET last_id=excluded.last_id, mentions=0', me.id, th.id, row.id);
  if (Array.isArray(b.tags) && b.tags.length) { try { await setPostTags(D, st, me, th, b.tags); } catch (e) { /* the post is made anyway, only the tags are skipped */ } }
  const who = await viewers(D, th);
  const [msg] = await hydrate(D, [row], me.id);
  await publish(env, who, 'channel_create', { channel: channelOut(th) });
  await publish(env, who, 'message_create', { message: msg, channel_id: th.id, server_id: th.server_id, mention_targets: [] });
  return json({ channel: channelOut(th), message: msg });
}

export const routes8 = [
  ['GET', /^\/api\/channels\/(\d+)\/posts$/, listPosts],
  ['POST', /^\/api\/channels\/(\d+)\/posts$/, createPost],
];
