import {AsyncLocalStorage} from 'node:async_hooks';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import pg from 'pg';

export function sqliteDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('./migrations/sqlite.sql', import.meta.url), 'utf8'));
  if (!db.prepare('PRAGMA table_info(projects)').all().some((column) => column.name === 'target_seconds')) {
    db.exec('ALTER TABLE projects ADD COLUMN target_seconds INTEGER NOT NULL DEFAULT 30 CHECK (target_seconds IN (30,60,90))');
  }
  const context = new AsyncLocalStorage();
  const connection = () => context.getStore() ?? db;
  let queue = Promise.resolve();
  return {
    postgres: false,
    get: (sql, ...args) => connection().prepare(sql).get(...args),
    all: (sql, ...args) => connection().prepare(sql).all(...args),
    run: (sql, ...args) => connection().prepare(sql).run(...args),
    transaction(work) {
      const result = queue.then(async () => {
        const tx = new DatabaseSync(file);
        try {
          tx.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
          const value = await context.run(tx, work);
          tx.exec('COMMIT');
          return value;
        } catch (error) {
          if (tx.isTransaction) tx.exec('ROLLBACK');
          throw error;
        } finally {
          tx.close();
        }
      });
      queue = result.catch(() => {});
      return result;
    },
  };
}

export function postgresDatabase({databaseUrl}) {
  const url = new URL(databaseUrl);
  for (const option of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(option);
  const pool = new pg.Pool({
    connectionString: url.toString(),
    max: 4,
    connectionTimeoutMillis: 8_000,
    ssl: {rejectUnauthorized: true, ...(process.env.STUDIO_DB_CA ? {ca: process.env.STUDIO_DB_CA} : {})},
  });
  pool.on('error', () => console.error('An idle PostgreSQL connection closed unexpectedly.'));
  const context = new AsyncLocalStorage();
  async function query(sql, args) {
    let index = 0;
    const bound = sql.replace(/\?/gu, () => '$' + ++index);
    const existing = context.getStore();
    if (existing) return existing.query(bound, args);
    const client = await pool.connect();
    try {
      await client.query('SET search_path TO studio');
      return await client.query(bound, args);
    } finally {
      client.release();
    }
  }
  return {
    postgres: true,
    close: () => pool.end(),
    get: async (sql, ...args) => (await query(sql, args)).rows[0],
    all: async (sql, ...args) => (await query(sql, args)).rows,
    run: async (sql, ...args) => ({changes: (await query(sql, args)).rowCount}),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL search_path TO studio');
        const value = await context.run(client, work);
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
