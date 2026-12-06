// Phosphor API, part 14: the Role Picker. A button at the top of a server (not a channel) where people answer a question and the answers give them roles.
// Server managers set up questions with answers that each point to a role. People can pick one answer or several (the manager chooses per question).
// Roles that could change how the server is run (admin, manage, kick, ban and so on) can never be given out this way.

import { bad, json, clean, standing, need, can, P } from './lib.js';
import { publish, serverMembers } from './core.js';

const MAX_Q = 12, MAX_A = 24;
const DANGER = P.ADMIN | P.MANAGE_SERVER | P.MANAGE_CHANNELS | P.MANAGE_ROLES | P.MANAGE_MESSAGES | P.KICK | P.BAN | P.MANAGE_EMOJIS;

async function view(D, sid, me, st) {
  const cfg = (await D.first('SELECT enabled, title FROM pick_cfg WHERE server_id=?', sid)) || { enabled: 1, title: '' };
  const canEdit = can(st, P.MANAGE_SERVER);
  const qs = await D.all('SELECT id, title, descr, multi FROM pick_q WHERE server_id=? ORDER BY position, id', sid);
  const as = qs.length ? await D.all('SELECT a.id, a.q_id, a.label, a.emoji, a.role_id, r.name AS role_name, r.color AS role_color, r.perms AS role_perms FROM pick_a a LEFT JOIN roles r ON r.id=a.role_id WHERE a.q_id IN (SELECT id FROM pick_q WHERE server_id=?) ORDER BY a.position, a.id', sid) : [];
  const mine = new Set((await D.all('SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?', sid, me.id)).map((r) => r.role_id));
  return {
    enabled: !!cfg.enabled, title: cfg.title || '', can_edit: canEdit,
    questions: qs.map((q) => ({ id: q.id, title: q.title, descr: q.descr, multi: !!q.multi, answers: as.filter((a) => a.q_id === q.id && a.role_name != null).map((a) => ({ id: a.id, label: a.label, emoji: a.emoji, role_id: a.role_id, role_name: a.role_name, role_color: a.role_color, safe: !(a.role_perms & DANGER), chosen: mine.has(a.role_id) })) })),
  };
}
async function get(x, m) {
  const { D, me } = x; const sid = Number(m[1]);
  const st = await standing(D, sid, me.id); need(st, 0, 'You are not in this server!');
  return json(await view(D, sid, me, st));
}
async function put(x, m) {
  const { D, me } = x; const sid = Number(m[1]);
  const st = await standing(D, sid, me.id); need(st, P.MANAGE_SERVER, 'You need to be able to manage the server to set up the role picker!');
  const b = await x.body();
  const qs = Array.isArray(b.questions) ? b.questions.slice(0, MAX_Q) : [];
  const roles = await D.all('SELECT id, perms, position, is_default FROM roles WHERE server_id=?', sid);
  const okRole = (id) => { const r = roles.find((x2) => x2.id === Number(id)); if (!r || r.is_default) return false; if (r.perms & DANGER) bad('Roles with admin or management powers cannot be given out by the picker!'); if (!st.owner && r.position >= st.top) bad('One of those roles is above yours!', 403); return true; };
  const stmts = [D.stmt('DELETE FROM pick_a WHERE q_id IN (SELECT id FROM pick_q WHERE server_id=?)', sid), D.stmt('DELETE FROM pick_q WHERE server_id=?', sid), D.stmt('INSERT INTO pick_cfg(server_id,enabled,title) VALUES(?,?,?) ON CONFLICT(server_id) DO UPDATE SET enabled=excluded.enabled, title=excluded.title', sid, b.enabled === false ? 0 : 1, clean(b.title, 60))];
  await D.batch(stmts);
  let pos = 0;
  for (const q of qs) {
    const title = clean(q.title, 120); if (!title) continue;
    const row = await D.first('INSERT INTO pick_q(server_id,title,descr,multi,position) VALUES(?,?,?,?,?) RETURNING id', sid, title, clean(q.descr, 300), q.multi ? 1 : 0, pos++);
    let ap = 0;
    for (const a of (Array.isArray(q.answers) ? q.answers.slice(0, MAX_A) : [])) {
      const label = clean(a.label, 60); if (!label || !okRole(a.role_id)) continue;
      await D.run('INSERT INTO pick_a(q_id,label,emoji,role_id,position) VALUES(?,?,?,?,?)', row.id, label, clean(a.emoji, 16), Number(a.role_id), ap++);
    }
  }
  return json(await view(D, sid, me, st));
}
async function pick(x, m) {
  const { D, me, env } = x; const sid = Number(m[1]);
  const st = await standing(D, sid, me.id); need(st, 0);
  const cfg = (await D.first('SELECT enabled FROM pick_cfg WHERE server_id=?', sid)) || { enabled: 1 };
  if (!cfg.enabled) bad('The role picker is turned off in this server!', 403);
  const b = await x.body();
  const q = await D.first('SELECT id, multi FROM pick_q WHERE id=? AND server_id=?', Number(b.q), sid);
  if (!q) bad('No such question!', 404);
  const answers = await D.all('SELECT a.id, a.role_id, r.perms FROM pick_a a JOIN roles r ON r.id=a.role_id AND r.server_id=? WHERE a.q_id=?', sid, q.id);
  const want = new Set((Array.isArray(b.answers) ? b.answers : []).map(Number));
  if (!q.multi && want.size > 1) bad('Pick just one answer for this question!');
  const stmts = [];
  for (const a of answers) {
    if (a.perms & DANGER) continue;
    if (want.has(a.id)) stmts.push(D.stmt('INSERT OR IGNORE INTO member_roles(server_id,user_id,role_id) VALUES(?,?,?)', sid, me.id, a.role_id));
    else stmts.push(D.stmt('DELETE FROM member_roles WHERE server_id=? AND user_id=? AND role_id=?', sid, me.id, a.role_id));
  }
  // a role that two answers share stays if either of them is picked
  if (stmts.length) await D.batch(stmts);
  const roleIds = (await D.all('SELECT role_id FROM member_roles WHERE server_id=? AND user_id=?', sid, me.id)).map((r) => r.role_id);
  await publish(env, await serverMembers(D, sid), 'member_update', { server_id: sid, user_id: me.id, role_ids: roleIds });
  return json({ ...(await view(D, sid, me, st)), role_ids: roleIds });
}

export const routes14 = [
  ['GET', /^\/api\/servers\/(\d+)\/picker$/, get],
  ['PUT', /^\/api\/servers\/(\d+)\/picker$/, put],
  ['POST', /^\/api\/servers\/(\d+)\/picker\/pick$/, pick],
];
