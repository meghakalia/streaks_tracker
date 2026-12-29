import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { addDays, defaultEnd } from '../public/streaks.js';

// Stands in for Cloudflare D1 using the SQLite built into Node.
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
  });
  const batch = async (statements) => {
    for (const statement of statements) await statement.run();
  };
  return { prepare, batch };
}

function setup() {
  const env = { DB: fakeD1(), PASSPHRASE: 'correct horse battery', SESSION_SECRET: 'test-secret' };
  const call = async (method, path, { body, cookie, origin } = {}) => {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;
    const response = await worker.fetch(new Request(`https://app.test${path}`, {
      method, headers, body: body && JSON.stringify(body),
    }), env);
    const raw = await response.text();
    return { status: response.status, raw, data: JSON.parse(raw), headers: response.headers };
  };
  const signIn = async () => {
    const r = await call('POST', '/api/login', { body: { passphrase: env.PASSPHRASE, timezone: 'Asia/Kolkata' } });
    return r.headers.get('Set-Cookie').split(';')[0];
  };
  return { call, signIn };
}

const secret = {
  name: 'Therapy journal', icon: '✍️', times_per_week: 3,
  hidden: true, alias: 'Operation Waffle', alias_icon: '🛸',
};

test('visitors never receive the real name or icon of a hidden task', async () => {
  const { call, signIn } = setup();
  const cookie = await signIn();
  assert.equal((await call('POST', '/api/tasks', { cookie, body: secret })).status, 201);

  for (const request of [{}, { cookie }]) {
    const r = await call('GET', '/api/state', request);
    assert.equal(r.data.tasks[0].name, 'Operation Waffle');
    assert.ok(!r.raw.includes('Therapy') && !r.raw.includes('✍️'));
  }
  assert.equal((await call('GET', '/api/state?reveal=1')).status, 401);
  assert.equal((await call('GET', '/api/state?reveal=1', { cookie })).data.tasks[0].name, 'Therapy journal');
});

test('visitors cannot change or export anything', async () => {
  const { call } = setup();
  const attempts = [
    ['POST', '/api/tasks', secret],
    ['PATCH', '/api/tasks/1', { archived: true }],
    ['DELETE', '/api/tasks/1'],
    ['PUT', '/api/tasks/1/days/2027-01-04', { status: 'done' }],
    ['POST', '/api/timezone', { timezone: 'UTC' }],
    ['GET', '/api/export'],
  ];
  for (const [method, path, body] of attempts) {
    assert.equal((await call(method, path, { body })).status, 401, `${method} ${path}`);
  }
  assert.equal((await call('GET', '/api/state', { cookie: `session=${Date.now() + 1e6}.abc123` })).data.owner, false);
});

test('ticking, unticking, the edit window and archiving', async () => {
  const { call, signIn } = setup();
  const cookie = await signIn();
  await call('POST', '/api/tasks', { cookie, body: { name: 'Read', icon: '📖', times_per_week: 7 } });
  const { today } = (await call('GET', '/api/state')).data;
  const put = (date, status) => call('PUT', `/api/tasks/1/days/${date}`, { cookie, body: { status } });

  assert.equal((await put(today, 'done')).status, 200);
  assert.equal((await put(today, 'skip')).status, 200);
  assert.deepEqual((await call('GET', '/api/state')).data.entries, [{ task_id: 1, date: today, status: 'skip' }]);
  assert.equal((await put(today, null)).status, 200);
  assert.deepEqual((await call('GET', '/api/state')).data.entries, []);
  assert.equal((await put(addDays(today, 1), 'done')).status, 400);
  assert.equal((await put(addDays(today, -1), 'done')).status, 400); // before the task began

  await call('PATCH', '/api/tasks/1', { cookie, body: { archived: true } });
  assert.equal((await put(today, 'done')).status, 400);
});

test('bad input is refused', async () => {
  const { call, signIn } = setup();
  const cookie = await signIn();
  const bad = [
    { ...secret, name: ' ' },
    { ...secret, times_per_week: 8 },
    { ...secret, alias: '' },
    { ...secret, alias: 'therapy journal' },
    { ...secret, alias_icon: secret.icon },
  ];
  for (const body of bad) assert.equal((await call('POST', '/api/tasks', { cookie, body })).status, 400);
  const foreign = await call('POST', '/api/tasks', { cookie, body: secret, origin: 'https://evil.test' });
  assert.equal(foreign.status, 403);
});

test('repeated wrong passphrases are locked out', async () => {
  const { call } = setup();
  const attempt = (passphrase) => call('POST', '/api/login', { body: { passphrase } });
  for (let i = 0; i < 10; i++) assert.equal((await attempt('nope')).status, 401);
  assert.equal((await attempt('correct horse battery')).status, 429);
});

test('start and end dates: defaults, limits and edits', async () => {
  const { call, signIn } = setup();
  const cookie = await signIn();
  const base = { name: 'Read', icon: '📖', times_per_week: 7 };
  const create = (extra) => call('POST', '/api/tasks', { cookie, body: { ...base, ...extra } });
  const patch = (body) => call('PATCH', '/api/tasks/1', { cookie, body });

  assert.equal((await create({})).status, 201);
  const state = (await call('GET', '/api/state')).data;
  const { today } = state;
  assert.equal(state.tasks[0].start_date, today);
  assert.equal(state.tasks[0].end_date, defaultEnd(today));

  const refused = [
    { start_date: addDays(today, -8) },
    { start_date: today, end_date: addDays(today, -1) },
    { start_date: addDays(today, -5), end_date: addDays(today, -1) },
    { start_date: '2027-02-30' },
    { end_date: 'soon' },
  ];
  for (const dates of refused) assert.equal((await create(dates)).status, 400, JSON.stringify(dates));

  assert.equal((await patch({ end_date: addDays(today, 90) })).status, 200);
  await call('PUT', `/api/tasks/1/days/${today}`, { cookie, body: { status: 'done' } });
  assert.equal((await patch({ start_date: addDays(today, 1) })).status, 400); // would strand a ticked day
  assert.equal((await patch({ name: 'Read more' })).status, 200);
  assert.equal((await call('GET', '/api/state')).data.tasks[0].end_date, addDays(today, 90));
});

test('deleting removes one task and its history', async () => {
  const { call, signIn } = setup();
  const cookie = await signIn();
  for (const name of ['Read', 'Run']) {
    await call('POST', '/api/tasks', { cookie, body: { name, icon: '📖', times_per_week: 7 } });
  }
  const { today } = (await call('GET', '/api/state')).data;
  for (const id of [1, 2]) await call('PUT', `/api/tasks/${id}/days/${today}`, { cookie, body: { status: 'done' } });

  assert.equal((await call('DELETE', '/api/tasks/1', { cookie })).status, 200);
  const state = (await call('GET', '/api/state')).data;
  assert.deepEqual(state.tasks.map((t) => t.name), ['Run']);
  assert.deepEqual(state.entries.map((e) => e.task_id), [2]);
  assert.equal((await call('DELETE', '/api/tasks/1', { cookie })).status, 404);
});
