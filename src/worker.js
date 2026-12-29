import { todayIn, canEdit, addDays, defaultEnd, EDIT_WINDOW } from '../public/streaks.js';

const OWNER_ID = 1;
const SESSION_DAYS = 90;
const MAX_FAILURES = 10;
const LOCK_MINUTES = 15;

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: 'Something went wrong' }, 500);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  const origin = request.headers.get('Origin');
  if (method !== 'GET' && origin && origin !== url.origin) throw new HttpError(403, 'Wrong origin');

  if (path === '/api/login' && method === 'POST') return login(request, env, url);
  if (path === '/api/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0, url) });
  }

  const owner = await isOwner(request, env);

  if (path === '/api/state' && method === 'GET') {
    const reveal = url.searchParams.get('reveal') === '1';
    if (reveal && !owner) throw new HttpError(401, 'Sign in first');
    return json(await readState(env, owner, reveal));
  }

  // Everything below changes or exports data.
  if (!owner) throw new HttpError(401, 'Sign in first');

  if (path === '/api/export' && method === 'GET') return exportData(env);
  if (path === '/api/timezone' && method === 'POST') {
    await saveTimezone(env, (await body(request)).timezone);
    return json({ ok: true });
  }
  if (path === '/api/tasks' && method === 'POST') return createTask(env, await body(request));

  let match = path.match(/^\/api\/tasks\/(\d+)$/);
  if (match && method === 'PATCH') return updateTask(env, Number(match[1]), await body(request));

  if (match && method === 'DELETE') return deleteTask(env, Number(match[1]));

  match = path.match(/^\/api\/tasks\/(\d+)\/days\/(\d{4}-\d{2}-\d{2})$/);
  if (match && method === 'PUT') {
    return setDay(env, Number(match[1]), match[2], (await body(request)).status);
  }

  throw new HttpError(404, 'Not found');
}

async function body(request) {
  try {
    const value = await request.json();
    if (value && typeof value === 'object') return value;
  } catch {}
  throw new HttpError(400, 'Expected JSON');
}

// ---- Sign-in ----

async function sign(env, text) {
  if (!env.PASSPHRASE || !env.SESSION_SECRET) {
    throw new HttpError(500, 'PASSPHRASE and SESSION_SECRET are not set');
  }
  const encoder = new TextEncoder();
  // Including the passphrase means changing it signs every device out.
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(`${env.SESSION_SECRET}:${env.PASSPHRASE}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Compares without stopping at the first different character.
function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cookie(value, maxAge, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `session=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure}`;
}

async function isOwner(request, env) {
  const found = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)session=(\d+)\.([0-9a-f]+)/);
  if (!found) return false;
  const [, expires, signature] = found;
  return Number(expires) > Date.now() && same(signature, await sign(env, expires));
}

async function login(request, env, url) {
  const { passphrase, timezone } = await body(request);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const since = Date.now() - LOCK_MINUTES * 60_000;

  await env.DB.prepare('DELETE FROM login_attempts WHERE time < ?').bind(since).run();
  const { failures } = await env.DB
    .prepare('SELECT COUNT(*) AS failures FROM login_attempts WHERE ip = ?').bind(ip).first();
  if (failures >= MAX_FAILURES) throw new HttpError(429, `Too many tries. Wait ${LOCK_MINUTES} minutes.`);

  const expires = String(Date.now() + SESSION_DAYS * 86_400_000);
  const session = `${expires}.${await sign(env, expires)}`;
  if (!same(await sign(env, String(passphrase)), await sign(env, env.PASSPHRASE))) {
    await env.DB.prepare('INSERT INTO login_attempts (ip, time) VALUES (?, ?)').bind(ip, Date.now()).run();
    throw new HttpError(401, 'Wrong passphrase');
  }

  if (timezone) await saveTimezone(env, timezone);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(session, SESSION_DAYS * 86_400, url) });
}

// ---- Data ----

async function saveTimezone(env, timezone) {
  try {
    todayIn(timezone);
  } catch {
    throw new HttpError(400, 'Unknown time zone');
  }
  await env.DB.prepare('UPDATE users SET timezone = ? WHERE id = ?').bind(String(timezone), OWNER_ID).run();
}

async function ownerToday(env) {
  const user = await env.DB.prepare('SELECT timezone FROM users WHERE id = ?').bind(OWNER_ID).first();
  return { timezone: user.timezone, today: todayIn(user.timezone) };
}

// The only place task rows become visitor-facing data. A hidden task gives
// out its real name and icon only when `reveal` is true.
function present(row, reveal) {
  const disguised = row.hidden && !reveal;
  const task = {
    id: row.id,
    name: disguised ? row.alias : row.name,
    icon: disguised ? row.alias_icon : row.icon,
    times_per_week: row.times_per_week,
    start_date: row.start_date,
    end_date: row.end_date,
    archived: row.archived_at !== null,
  };
  if (reveal) {
    Object.assign(task, { hidden: Boolean(row.hidden), alias: row.alias, alias_icon: row.alias_icon });
  }
  return task;
}

async function allRows(env) {
  const tasks = await env.DB.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY id').bind(OWNER_ID).all();
  const entries = await env.DB
    .prepare('SELECT e.task_id, e.date, e.status FROM entries e JOIN tasks t ON t.id = e.task_id WHERE t.user_id = ?')
    .bind(OWNER_ID).all();
  return { tasks: tasks.results, entries: entries.results };
}

async function readState(env, owner, reveal) {
  const { tasks, entries } = await allRows(env);
  return {
    owner,
    ...(await ownerToday(env)),
    tasks: tasks.map((row) => present(row, reveal)),
    entries,
  };
}

async function exportData(env) {
  return json(await allRows(env), 200, {
    'Content-Disposition': 'attachment; filename="streaks-backup.json"',
  });
}

function text(value, label, max) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean || clean.length > max) throw new HttpError(400, `${label} must be 1 to ${max} characters`);
  return clean;
}

function taskFields(input) {
  const fields = {
    name: text(input.name, 'Name', 60),
    icon: text(input.icon, 'Icon', 16),
    hidden: input.hidden ? 1 : 0,
    alias: null,
    alias_icon: null,
  };
  if (input.alias) fields.alias = text(input.alias, 'Pseudonym', 60);
  if (input.alias_icon) fields.alias_icon = text(input.alias_icon, 'Decoy icon', 16);
  if (fields.hidden) {
    if (!fields.alias || !fields.alias_icon) throw new HttpError(400, 'A hidden task needs a pseudonym and decoy icon');
    if (fields.alias.toLowerCase() === fields.name.toLowerCase()) throw new HttpError(400, 'The pseudonym must differ from the name');
    if (fields.alias_icon === fields.icon) throw new HttpError(400, 'The decoy icon must differ from the real one');
  }
  return fields;
}

function isDate(value) {
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
  } catch {
    return false;
  }
}

// `before` is the saved task when editing. Only dates that change are limited.
function taskDates(input, today, before) {
  const start = input.start_date ?? today;
  const end = input.end_date ?? (isDate(start) ? defaultEnd(start) : null);
  if (!isDate(start) || !isDate(end)) throw new HttpError(400, 'Choose a start and end date');
  if (end < start) throw new HttpError(400, 'The end date is before the start date');
  if (start !== before?.start_date && start < addDays(today, -EDIT_WINDOW)) {
    throw new HttpError(400, `The start date can be at most ${EDIT_WINDOW} days ago`);
  }
  if (end !== before?.end_date && end < today) throw new HttpError(400, 'The end date has already passed');
  return { start, end };
}

async function findTask(env, id) {
  const row = await env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').bind(id, OWNER_ID).first();
  if (!row) throw new HttpError(404, 'No such task');
  return row;
}

async function createTask(env, input) {
  const f = taskFields(input);
  const times = input.times_per_week;
  if (!Number.isInteger(times) || times < 1 || times > 7) throw new HttpError(400, 'Choose how often');
  const { today } = await ownerToday(env);
  const { start, end } = taskDates(input, today);
  await env.DB.prepare(
    'INSERT INTO tasks (user_id, name, icon, alias, alias_icon, hidden, times_per_week, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(OWNER_ID, f.name, f.icon, f.alias, f.alias_icon, f.hidden, times, start, end).run();
  return json({ ok: true }, 201);
}

async function updateTask(env, id, input) {
  const row = await findTask(env, id);
  if (input.archived === true) {
    const { today } = await ownerToday(env);
    await env.DB.prepare('UPDATE tasks SET archived_at = ? WHERE id = ?').bind(today, id).run();
    return json({ ok: true });
  }
  const f = taskFields({ ...row, ...input });
  const { today } = await ownerToday(env);
  const { start, end } = taskDates({ ...row, ...input }, today, row);
  const earlier = await env.DB.prepare('SELECT date FROM entries WHERE task_id = ? AND date < ? LIMIT 1')
    .bind(id, start).first();
  if (earlier) throw new HttpError(400, 'There are days recorded before that start date');
  await env.DB.prepare(
    'UPDATE tasks SET name = ?, icon = ?, alias = ?, alias_icon = ?, hidden = ?, start_date = ?, end_date = ? WHERE id = ?',
  ).bind(f.name, f.icon, f.alias, f.alias_icon, f.hidden, start, end, id).run();
  return json({ ok: true });
}

// Removes the task and its history for good.
async function deleteTask(env, id) {
  await findTask(env, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM entries WHERE task_id = ?').bind(id),
    env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}

async function setDay(env, id, date, status) {
  const task = await findTask(env, id);
  const { today } = await ownerToday(env);
  if (task.archived_at !== null || !canEdit(task, date, today)) throw new HttpError(400, 'That day can no longer be changed');
  if (status === null) {
    await env.DB.prepare('DELETE FROM entries WHERE task_id = ? AND date = ?').bind(id, date).run();
  } else if (status === 'done' || status === 'skip') {
    await env.DB.prepare(
      'INSERT INTO entries (task_id, date, status) VALUES (?, ?, ?) ON CONFLICT (task_id, date) DO UPDATE SET status = excluded.status',
    ).bind(id, date, status).run();
  } else {
    throw new HttpError(400, 'Unknown status');
  }
  return json({ ok: true });
}
