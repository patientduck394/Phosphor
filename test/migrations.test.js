import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/migrations.js';
import { DDL, SCHEMA_VERSION } from '../src/schema.js';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  let fail = null;
  const DB = {
    prepare(sql) {
      let args = [];
      const stmt = {
        sql,
        bind(...values) { args = values; return stmt; },
        async first() { return sqlite.prepare(sql).get(...args) || null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() {
          if (fail && fail(sql)) throw Error('injected failure');
          return sqlite.prepare(sql).run(...args);
        }
      };
      return stmt;
    },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const result = [];
        for (const stmt of stmts) result.push(await stmt.run());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    }
  };
  return { sqlite, env: { DB }, fail(fn) { fail = fn; } };
}

test('fresh database upgrades and repeated startup is harmless', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, String(SCHEMA_VERSION));
    await migrate(f.env);
    assert.ok(f.sqlite.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'email'));
  } finally { f.sqlite.close(); }
});

test('tag colors upgrade safely and preserve existing server tags', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("ALTER TABLE servers DROP COLUMN tag_color; UPDATE meta SET v='34' WHERE k='schema'; INSERT INTO servers(name,owner_id,created,tag,tag_icon) VALUES('Studio',1,1,'STUD','p:star')");
    f.fail(sql => sql.includes('ADD COLUMN tag_color'));
    await assert.rejects(migrate(f.env), /injected failure/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '34');
    f.fail(null);
    await migrate(f.env);
    await migrate(f.env);
    assert.deepEqual({ ...f.sqlite.prepare('SELECT tag,tag_icon,tag_color FROM servers').get() }, { tag: 'STUD', tag_icon: 'p:star', tag_color: '' });
  } finally { f.sqlite.close(); }
});

test('failed upgrade rolls back changes and version; retry preserves data', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("UPDATE meta SET v='31' WHERE k='schema'; DROP INDEX users_email; ALTER TABLE users DROP COLUMN email;");
    f.sqlite.exec("INSERT INTO users(username,pw,created) VALUES('sample','placeholder',1)");
    f.fail(sql => sql.includes('CREATE UNIQUE INDEX IF NOT EXISTS users_email'));
    await assert.rejects(migrate(f.env), /injected failure/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '31');
    assert.ok(!f.sqlite.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'email'));
    f.fail(null);
    await migrate(f.env);
    assert.equal(f.sqlite.prepare("SELECT username FROM users").get().username, 'sample');
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, String(SCHEMA_VERSION));
  } finally { f.sqlite.close(); }
});

test('existing columns are accepted on a partially applied upgrade', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("UPDATE meta SET v='31' WHERE k='schema'; DROP INDEX users_email;");
    await migrate(f.env);
    assert.ok(f.sqlite.prepare("SELECT name FROM sqlite_master WHERE name='users_email'").get());
  } finally { f.sqlite.close(); }
});

test('unexpected metadata errors do not reset the schema', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("UPDATE meta SET v='999' WHERE k='schema'");
    await assert.rejects(migrate(f.env), /Unsupported/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '999');
  } finally { f.sqlite.close(); }
});

test('ambiguous old whiteboard conversion stops without changing data', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("UPDATE meta SET v='14' WHERE k='schema'; INSERT INTO stickies(channel_id,author_id,created,updated,x,y) VALUES(1,1,1,1,400,250)");
    await assert.rejects(migrate(f.env), /Ambiguous prior version 15/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '14');
    assert.equal(f.sqlite.prepare("SELECT x FROM stickies").get().x, 400);
  } finally { f.sqlite.close(); }
});

test('ambiguous old favorites conversion stops without duplicating categories', async () => {
  const f = fixture();
  try {
    await migrate(f.env);
    f.sqlite.exec("UPDATE meta SET v='18' WHERE k='schema'; INSERT INTO fav_cats(user_id,name,created) VALUES(1,'Messages',1)");
    await assert.rejects(migrate(f.env), /Ambiguous prior version 19/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '18');
    assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM fav_cats").get().n, 1);
  } finally { f.sqlite.close(); }
});

import * as schema from '../src/schema.js';

// Build an older schema with the original migrations, before adding user data.
function oldDatabase(f, version) {
  for (const sql of schema.DDL) f.sqlite.exec(sql);
  for (const v of [2,3,4,5,6,8,9,10,11,13,14,15,16,17,18]) {
    if (v > version) break;
    for (const sql of schema['MIGRATE_' + v]) {
      const match = /^ALTER TABLE (\w+) ADD COLUMN (\w+)\b/i.exec(sql);
      if (match && f.sqlite.prepare('PRAGMA table_info("' + match[1] + '")').all().some(c => c.name === match[2])) continue;
      f.sqlite.exec(sql);
    }
  }
  f.sqlite.prepare("INSERT INTO meta(k,v) VALUES('schema',?)").run(String(version));
}

test('old whiteboard coordinates survive a failed upgrade and scale once on retry', async () => {
  const f = fixture();
  try {
    oldDatabase(f, 14);
    f.sqlite.exec("INSERT INTO stickies(channel_id,author_id,created,updated,x,y) VALUES(1,1,1,1,120,-80)");
    f.fail(sql => sql.startsWith('UPDATE stickies SET x'));
    await assert.rejects(migrate(f.env), /injected failure/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '14');
    assert.deepEqual({...f.sqlite.prepare('SELECT x,y FROM stickies').get()}, {x:120,y:-80});
    assert.ok(!f.sqlite.prepare('PRAGMA table_info(stickies)').all().some(c => c.name === 'pinned'));
    f.fail(null);
    await migrate(f.env);
    await migrate(f.env);
    assert.deepEqual({...f.sqlite.prepare('SELECT x,y FROM stickies').get()}, {x:480,y:-200});
  } finally { f.sqlite.close(); }
});

test('saved messages migrate once and survive a failed copy', async () => {
  const f = fixture();
  try {
    oldDatabase(f, 18);
    f.sqlite.exec('INSERT INTO saved(user_id,message_id,created) VALUES(1,10,100),(1,11,110),(2,10,120)');
    f.fail(sql => sql.startsWith('INSERT INTO favs('));
    await assert.rejects(migrate(f.env), /injected failure/);
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '18');
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM fav_cats').get().n, 0);
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM saved').get().n, 3);
    f.fail(null);
    await migrate(f.env);
    await migrate(f.env);
    const rows = f.sqlite.prepare("SELECT user_id,target_id,created FROM favs WHERE kind='message' ORDER BY user_id,target_id").all().map(r => ({...r}));
    assert.deepEqual(rows, [{user_id:1,target_id:10,created:100},{user_id:1,target_id:11,created:110},{user_id:2,target_id:10,created:120}]);
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM fav_cats').get().n, 2);
  } finally { f.sqlite.close(); }
});

test('legacy interrupted coordinate conversion is not repeated', async () => {
  const f = fixture();
  try {
    oldDatabase(f, 14);
    f.sqlite.exec("ALTER TABLE stickies ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0; INSERT INTO stickies(channel_id,author_id,created,updated,x,y) VALUES(1,1,1,1,480,-200)");
    await assert.rejects(migrate(f.env), /Ambiguous prior version 15/);
    assert.deepEqual({...f.sqlite.prepare('SELECT x,y FROM stickies').get()}, {x:480,y:-200});
  } finally { f.sqlite.close(); }
});

test('legacy interrupted favorites copy is not repeated', async () => {
  const f = fixture();
  try {
    oldDatabase(f, 18);
    f.sqlite.exec("INSERT INTO saved VALUES(1,10,100); INSERT INTO fav_cats(user_id,name,created) VALUES(1,'Messages',100)");
    await assert.rejects(migrate(f.env), /Ambiguous prior version 19/);
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM fav_cats').get().n, 1);
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM saved').get().n, 1);
  } finally { f.sqlite.close(); }
});
