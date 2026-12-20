import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/migrations.js';
import { db } from '../src/lib.js';
import { routes } from '../src/api.js';
import { routes19 } from '../src/api19.js';
import { routes13 } from '../src/api13.js';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  const DB = {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...values) { args = values; return stmt; },
        async first() { return sqlite.prepare(sql).get(...args) || null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() {
          const r = sqlite.prepare(sql).run(...args);
          return { meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
        }
      };
      return stmt;
    },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    }
  };
  const env = { DB, HUB: { idFromName: () => 'hub', get: () => ({ fetch: async () => ({}) }) } };
  const D = db(env);
  const call = async (method, path, body = {}) => {
    for (const [verb, pattern, handler] of [...routes, ...routes19, ...routes13]) {
      const match = path.match(pattern);
      if (verb === method && match) {
        const response = await handler({ D, env, me: { id: 1, username: 'sunny' }, body: async () => body }, match);
        return response.json();
      }
    }
    throw Error('Route not found');
  };
  return { sqlite, env, D, call };
}

test('changing a worn tag and profile color returns the same tag on save and reload', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec(`INSERT INTO users(id,username,display,pw,created) VALUES(1,'sunny','Sunny','!',1);
      INSERT INTO servers(id,name,owner_id,created,tag,tag_icon,tag_color) VALUES
      (1,'First',1,1,'SILLY','p:cat','#ff00aa'),(2,'Second',1,1,'TEST','p:star','#00aaff');
      INSERT INTO members(server_id,user_id,joined) VALUES(1,1,1),(2,1,1);`);
    await f.call('PUT', '/api/me/tag', { server_id: 1 });
    const switched = await f.call('PUT', '/api/me/tag', { server_id: 2 });
    assert.deepEqual(switched.tag, { t: 'TEST', i: 'p:star', c: '#00aaff' });
    const saved = await f.call('PATCH', '/api/me', { color: '#123456', banner: '#654321' });
    assert.deepEqual(saved.me.tag, switched.tag);
    assert.equal(saved.me.color, '#123456');
    assert.equal(saved.me.banner, '#654321');
    const boot = await f.call('GET', '/api/bootstrap');
    assert.deepEqual(boot.me.tag, switched.tag);
    const profile = await f.call('GET', '/api/users/1');
    assert.deepEqual(profile.user.tag, switched.tag);
    await f.call('PUT', '/api/me/tag', { server_id: null });
    assert.equal((await f.call('PATCH', '/api/me', { color: '#abcdef' })).me.tag, null);
  } finally { f.sqlite.close(); }
});

test('adding a person persists in the category after a fresh Favorites load', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("INSERT INTO users(id,username,display,pw,created) VALUES(1,'sunny','Sunny','!',1),(2,'duck','Duck','!',1)");
    const cat = await f.call('POST', '/api/favorites/cats', { name: 'People' });
    const body = { cat_id: cat.id, kind: 'user', target_id: 2 };
    assert.equal((await f.call('POST', '/api/favorites/items', body)).ok, true);
    assert.equal((await f.call('POST', '/api/favorites/items', body)).already, true);
    const { cats } = await f.call('GET', '/api/favorites');
    assert.equal(cats[0].items.length, 1);
    assert.equal(cats[0].items[0].user.display, 'Duck');
    await f.call('DELETE', '/api/favorites/items/' + cats[0].items[0].id);
    assert.equal((await f.call('GET', '/api/favorites')).cats[0].items.length, 0);
  } finally { f.sqlite.close(); }
});
