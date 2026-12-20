import { db } from './lib.js';
import * as schema from './schema.js';

// Preserve the original upgrade order. Each upgrade and the version marker
// are submitted in one D1 batch, which rolls back if any statement fails.
const versions = [2, 32, 31, 30, 28, 25, 24, 19, 18, 17, 16, 15, 14, 13, 11, 10, 9, 8, 6, 5, 4, 3, 35];

export async function migrate(env) {
  const D = db(env);
  // A missing metadata table is expected only on a fresh database.
  const meta = await D.first("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'");
  const row = meta ? await D.first("SELECT v FROM meta WHERE k='schema'") : null;
  const have = row ? Number(row.v) : 0;
  if (!Number.isInteger(have) || have < 0 || have > schema.SCHEMA_VERSION) {
    throw new Error('Unsupported database schema version');
  }
  if (have === schema.SCHEMA_VERSION) return;

  // CREATE IF NOT EXISTS statements are safe to repeat. Do not advance the
  // version if any of them fails.
  // D1 may prepare a batch before its new tables exist. Create tables
  // before preparing indexes that depend on them.
  const tables = schema.DDL.filter(s => /^CREATE TABLE/i.test(s));
  const other = schema.DDL.filter(s => !/^CREATE TABLE/i.test(s));
  await D.batch(tables.map(s => D.stmt(s)));
  await D.batch(other.map(s => D.stmt(s)));
  // Reject a stale plan if another Worker upgraded the database meanwhile.
  await D.run('CREATE TABLE IF NOT EXISTS migration_guard (ok INTEGER NOT NULL CHECK(ok = 1))');
  const statements = [D.stmt(
    "INSERT INTO migration_guard(ok) SELECT CASE WHEN COALESCE((SELECT CAST(v AS INTEGER) FROM meta WHERE k='schema'), 0)=? THEN 1 ELSE 0 END",
    have
  )];
  const columns = new Map();
  async function tableColumns(table) {
    if (!columns.has(table)) {
      const rows = await D.all('PRAGMA table_info("' + table + '")');
      columns.set(table, new Set(rows.map(r => r.name.toLowerCase())));
    }
    return columns.get(table);
  }
  for (const version of versions) {
    if (have >= version) continue;
    const queries = schema['MIGRATE_' + (version === 24 ? 23 : version)];
    if (!queries) throw new Error('Missing migration ' + version);
    for (const sql of queries) {
      const alter = /^ALTER TABLE (\w+) ADD COLUMN (\w+)\b/i.exec(sql);
      if (alter) {
        const names = await tableColumns(alter[1]);
        const column = alter[2].toLowerCase();
        if (names.has(column)) {
          // Version 15 rescales existing coordinates. An earlier interrupted
          // run may already have rescaled them, which cannot be inferred.
          if (version === 15 && have > 0) {
            const rows = await D.first('SELECT 1 AS x FROM stickies LIMIT 1');
            if (rows) throw new Error('Ambiguous prior version 15 upgrade; review whiteboard coordinates before retrying');
          }
          continue;
        }
        names.add(column);
      }
      // Version 19 copies saved messages into favorites. Avoid duplicating
      // copies left by an older interrupted upgrade.
      if (version === 19 && have > 0) {
        const existing = await D.first("SELECT 1 AS x FROM fav_cats WHERE name='Messages' LIMIT 1");
        if (existing) throw new Error('Ambiguous prior version 19 upgrade; review favorites before retrying');
      }
      statements.push(D.stmt(sql));
    }
  }
  statements.push(D.stmt("DELETE FROM migration_guard"));
  statements.push(D.stmt("INSERT INTO meta(k,v) VALUES('schema',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(schema.SCHEMA_VERSION)));
  // Do not use D.batch here because it splits statements into separate batches.
  await env.DB.batch(statements);
}
