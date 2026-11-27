import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { openLab } from '../database.js';
import { createApp } from '../server.js';
import { parseBook, starter } from '../public/book.js';

async function labFor(t, engine) {
  const dir = await mkdtemp(join(tmpdir(), 'fieldbook-test-'));
  const lab = await openLab(dir);
  t.after(async () => {
    lab.close();
    const mini = engine === 'postgres' && process.env.TEST_MINIPG && !process.env.FIELDBOOK_POSTGRES_URL
      ? [process.env.MINIPG || 'minipg', 'practice.pgdb']
      : engine === 'mariadb' && process.env.TEST_MINIMARIADB && !process.env.FIELDBOOK_MARIADB_URL
        ? [process.env.MINIMARIADB || 'minimariadb', 'practice.mariadb'] : null;
    if (mini) execFileSync(mini[0], ['stop', join(dir, mini[1])], { stdio: 'ignore', timeout: 10000 });
    await rm(dir, { recursive: true, force: true });
  });
  return lab;
}

for (const [engine, enabled] of [
  ['sqlite', true],
  ['postgres', process.env.FIELDBOOK_POSTGRES_URL || process.env.TEST_MINIPG],
  ['mariadb', process.env.FIELDBOOK_MARIADB_URL || process.env.TEST_MINIMARIADB]
]) {
  test(`${engine}: seed twice, browse, run every built-in example, and write`, { skip: !enabled }, async t => {
    const lab = await labFor(t, engine);
    await lab.request(engine, 'seed');
    await lab.request(engine, 'seed');
    const tables = await lab.request(engine, 'schema');
    assert.ok(tables.some(([name]) => name === 'books'));
    for (const lesson of starter.lessons) {
      const sql = typeof lesson.sql === 'string' ? lesson.sql : lesson.sql[engine];
      const output = await lab.request(engine, 'query', sql);
      assert.ok(output.columns.length && output.rows.length);
    }
    const duplicates = await lab.request(engine, 'query', 'SELECT 1 AS n, 2 AS n');
    assert.deepEqual(duplicates.columns, ['n', 'n']);
    assert.equal(Number(duplicates.rows[0][1]), 2);
    const write = await lab.request(engine, 'query', 'UPDATE books SET published = 1970 WHERE id = 1');
    assert.equal(Number(write.changes), 1);
    await assert.rejects(lab.request(engine, 'query', 'SELECT 1; SELECT 2'));
  });
}

test('JSON book validation and dialect variants', () => {
  assert.deepEqual(parseBook(JSON.stringify(starter)), starter);
  assert.throws(() => parseBook('{"version":1,"title":"Empty","lessons":[]}'));
  assert.throws(() => parseBook(JSON.stringify({ ...starter, lessons: [{ title: 'Test', body: 'Task', sql: { other: 'SELECT 1' } }] })));
});

test('loopback API serves the UI, preserves integers, and rejects cross-origin writes', async t => {
  const lab = await labFor(t);
  const server = createApp(lab).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.match(await (await fetch(origin)).text(), /SQL Fieldbook/);
  const request = originHeader => fetch(`${origin}/api`, {
    method: 'POST',
    headers: { Origin: originHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({ engine: 'sqlite', action: 'query', sql: "SELECT 9223372036854775807 AS n, '世界' AS label" })
  });
  assert.equal((await request('http://example.org')).status, 403);
  const response = await request(origin);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.rows, [['9223372036854775807', '世界']]);
});
