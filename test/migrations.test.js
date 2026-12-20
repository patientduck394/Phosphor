import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/migrations.js';
import { DDL } from '../src/schema.js';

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
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '34');
    await migrate(f.env);
    assert.ok(f.sqlite.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'email'));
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
    assert.equal(f.sqlite.prepare("SELECT v FROM meta WHERE k='schema'").get().v, '34');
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
