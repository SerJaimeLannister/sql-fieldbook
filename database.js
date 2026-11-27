import { DatabaseSync, constants } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';
import mysql from 'mysql2/promise';

const exec = promisify(execFile);
const limit = 500;
export const engines = ['sqlite', 'postgres', 'mariadb'];
export const seed = [
  'CREATE TABLE IF NOT EXISTS authors (id INTEGER PRIMARY KEY, name VARCHAR(120) NOT NULL)',
  'CREATE TABLE IF NOT EXISTS books (id INTEGER PRIMARY KEY, author_id INTEGER NOT NULL, title VARCHAR(160) NOT NULL, published INTEGER NOT NULL, FOREIGN KEY (author_id) REFERENCES authors(id))',
  "INSERT INTO authors SELECT 1, 'Ursula K. Le Guin' FROM (SELECT 1 AS n) AS sample WHERE NOT EXISTS (SELECT 1 FROM authors WHERE id = 1)",
  "INSERT INTO authors SELECT 2, 'James Baldwin' FROM (SELECT 1 AS n) AS sample WHERE NOT EXISTS (SELECT 1 FROM authors WHERE id = 2)",
  "INSERT INTO books SELECT 1, 1, 'A Wizard of Earthsea', 1968 FROM (SELECT 1 AS n) AS sample WHERE NOT EXISTS (SELECT 1 FROM books WHERE id = 1)",
  "INSERT INTO books SELECT 2, 1, 'The Left Hand of Darkness', 1969 FROM (SELECT 1 AS n) AS sample WHERE NOT EXISTS (SELECT 1 FROM books WHERE id = 2)",
  "INSERT INTO books SELECT 3, 2, 'Go Tell It on the Mountain', 1953 FROM (SELECT 1 AS n) AS sample WHERE NOT EXISTS (SELECT 1 FROM books WHERE id = 3)"
];

function result(columns, rows, changes = null) {
  return { columns, rows: rows.slice(0, limit), truncated: rows.length > limit, changes };
}

export async function openLab(directory, env = process.env) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const local = new DatabaseSync(join(directory, 'practice.sqlite'), { allowExtension: false });
  local.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
  local.setAuthorizer(action => action === constants.SQLITE_ATTACH ? constants.SQLITE_DENY : constants.SQLITE_OK);
  const pending = new Map();
  async function url(engine) {
    const postgres = engine === 'postgres';
    const configured = env[postgres ? 'FIELDBOOK_POSTGRES_URL' : 'FIELDBOOK_MARIADB_URL'];
    if (configured) return configured;
    const binary = env[postgres ? 'MINIPG' : 'MINIMARIADB'] || (postgres ? 'minipg' : 'minimariadb');
    try {
      const path = join(directory, postgres ? 'practice.pgdb' : 'practice.mariadb');
      // `url` alone may return a preferred port without starting the server.
      const { stdout } = await exec(binary, ['run', path, '--', process.execPath, '-e',
        'process.stdout.write(process.env.DATABASE_URL || "")'], { timeout: 90000 });
      const address = stdout.trim();
      new URL(address);
      return address;
    } catch {
      throw new Error(`Could not start ${binary}. Check the README for installation and connection options.`);
    }
  }
  async function withQuery(engine, work) {
    if (!engines.includes(engine)) throw new Error('Unknown engine.');
    if (engine === 'sqlite') return work(async sql => {
      const statement = local.prepare(sql);
      if (!/^(?:\s|--[^\n]*(?:\n|$)|\/\*(?:[^*]|\*(?!\/))*\*\/)*$/.test(sql.slice(statement.sourceSQL.length))) {
        throw new Error('Run one statement at a time.');
      }
      statement.setReturnArrays(true);
      statement.setReadBigInts(true);
      const columns = statement.columns().map(column => column.name);
      if (!columns.length) return result([], [], statement.run().changes);
      const rows = [];
      for (const row of statement.iterate()) {
        rows.push(row);
        if (rows.length > limit) break;
      }
      return result(columns, rows);
    });
    const address = await url(engine);
    if (engine === 'postgres') {
      const client = new pg.Client({ connectionString: address, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
      try {
        await client.connect();
        return await work(async text => {
          const reply = await client.query({ text, rowMode: 'array', queryMode: 'extended' });
          return result(reply.fields.map(field => field.name), reply.rows, reply.fields.length ? null : reply.rowCount);
        });
      } finally { await client.end(); }
    }
    const client = await mysql.createConnection({ uri: address, rowsAsArray: true, supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false, connectTimeout: 5000 });
    try {
      await client.query('SET SESSION max_statement_time = 10');
      return await work(async sql => {
        const [rows, fields] = await client.query({ sql, timeout: 12000 });
        if (fields && Array.isArray(fields[0])) throw new Error('This statement returned multiple result sets, which the editor cannot display.');
        return fields ? result(fields.map(field => field.name), rows) : result([], [], rows.affectedRows);
      });
    } finally { client.destroy(); }
  }
  const schema = {
    sqlite: "SELECT name, type FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
    postgres: 'SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name',
    mariadb: 'SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME'
  };
  return {
    close: () => local.close(),
    request(engine, action, sql) {
      const job = (pending.get(engine) || Promise.resolve()).catch(() => {}).then(() => withQuery(engine, async query => {
        if (action === 'schema') return (await query(schema[engine])).rows;
        if (action === 'seed') {
          for (const statement of seed) await query(statement);
          return { seeded: true };
        }
        if (action !== 'query' || typeof sql !== 'string' || !sql.trim() || sql.length > 50000) throw new Error('Enter one SQL statement (up to 50,000 characters).');
        return query(sql);
      }));
      pending.set(engine, job);
      return job;
    }
  };
}
