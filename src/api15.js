// Phosphor API, part 15: tags on Forum and Gallery posts. A channel keeps its own list of tags (a name and a color each, like a green "Fixed" or a yellow "In progress").
// Managers of channels make and change the tags. People can tag their own posts, and moderators can tag any post. A channel can be set so that ONLY moderators tag.

import { bad, json, clean, cleanName, inList, need, can, P } from './lib.js';
import { publish, viewers, channelFor, channelOut } from './core.js';

const MAX_TAGS = 20, MAX_ON_POST = 5;
const isColor = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || ''));
const isMod = (st) => !!st && (st.owner || (st.perms & (P.ADMIN | P.MANAGE_MESSAGES | P.MANAGE_CHANNELS)) !== 0);

async function tagList(D, channelId) {
  const tags = await D.all('SELECT id, name, color, filter_only FROM post_tags WHERE channel_id=? ORDER BY position, id', channelId);
  const cfg = await D.first('SELECT mod_only FROM post_tag_cfg WHERE channel_id=?', channelId);
  return { tags, mod_only: !!(cfg && cfg.mod_only) };
}
async function getTags(x, m) {
  const { D, me } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (!['forum', 'gallery'].includes(ch.type)) bad('This channel does not have posts!');
  return json({ ...(await tagList(D, ch.id)), can_manage: can(st, P.MANAGE_CHANNELS), mod: isMod(st) });
}
// the manager's save: the whole list at once (tags with an id keep their posts, tags that are gone are removed from every post)
async function putTags(x, m) {
  const { D, me } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (!['forum', 'gallery'].includes(ch.type)) bad('This channel does not have posts!');
  need(st, P.MANAGE_CHANNELS, 'You need to be able to manage channels to change the tags!');
  const b = await x.body();
  const incoming = (Array.isArray(b.tags) ? b.tags : []).slice(0, MAX_TAGS);
  const have = await D.all('SELECT id FROM post_tags WHERE channel_id=?', ch.id), haveIds = new Set(have.map((t) => t.id)), keep = new Set();
  let pos = 0;
  for (const t of incoming) {
    const name = cleanName(t.name, 24); if (!name) continue;
    const color = isColor(t.color) ? String(t.color).toLowerCase() : '#22c55e', fo = t.filter_only ? 1 : 0;
    if (t.id && haveIds.has(Number(t.id))) { await D.run('UPDATE post_tags SET name=?, color=?, position=?, filter_only=? WHERE id=?', name, color, pos++, fo, Number(t.id)); keep.add(Number(t.id)); }
    else { const row = await D.first('INSERT INTO post_tags(channel_id,name,color,position,filter_only) VALUES(?,?,?,?,?) RETURNING id', ch.id, name, color, pos++, fo); keep.add(row.id); }
  }
  for (const id of haveIds) if (!keep.has(id)) await D.batch([D.stmt('DELETE FROM post_tag_links WHERE tag_id=?', id), D.stmt('DELETE FROM post_tags WHERE id=?', id)]);
  await D.run('INSERT INTO post_tag_cfg(channel_id,mod_only) VALUES(?,?) ON CONFLICT(channel_id) DO UPDATE SET mod_only=excluded.mod_only', ch.id, b.mod_only ? 1 : 0);
  await publish(x.env, await viewers(D, ch), 'channel_update', { channel: channelOut(ch) });   // open Forum lists refresh
  return json({ ...(await tagList(D, ch.id)), can_manage: true, mod: true });
}
// which tags a post wears: its author, or a moderator (and only moderators when the channel says so)
export async function setPostTags(D, st, me, thread, ids) {
  const parent = await D.first('SELECT id, type FROM channels WHERE id=?', thread.parent_id);
  if (!parent || !['forum', 'gallery'].includes(parent.type)) bad('That is not a post!');
  const cfg = await D.first('SELECT mod_only FROM post_tag_cfg WHERE channel_id=?', parent.id), mod = isMod(st);
  if (!mod && (cfg && cfg.mod_only)) bad('Only moderators can tag posts in this channel!', 403);
  if (!mod && thread.owner_id !== me.id) bad('You can only tag your own posts!', 403);
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))].slice(0, MAX_ON_POST);
  const ok = want.length ? (await D.all(`SELECT id FROM post_tags WHERE channel_id=? AND id IN (${inList(want.length)})`, parent.id, ...want)).map((r) => r.id) : [];
  await D.batch([D.stmt('DELETE FROM post_tag_links WHERE thread_id=?', thread.id), ...ok.map((id) => D.stmt('INSERT INTO post_tag_links(thread_id,tag_id) VALUES(?,?)', thread.id, id))]);
  return ok;
}
async function putPostTags(x, m) {
  const { D, me, env } = x;
  const { ch, st } = await channelFor(D, me.id, Number(m[1]));
  if (ch.type !== 'thread') bad('That is not a post!');
  const b = await x.body();
  const ids = await setPostTags(D, st, me, ch, b.tags);
  await publish(env, await viewers(D, ch), 'channel_update', { channel: channelOut(ch) });
  return json({ tags: ids });
}

export const routes15 = [
  ['GET', /^\/api\/channels\/(\d+)\/tags$/, getTags],
  ['PUT', /^\/api\/channels\/(\d+)\/tags$/, putTags],
  ['PUT', /^\/api\/posts\/(\d+)\/tags$/, putPostTags],
];
