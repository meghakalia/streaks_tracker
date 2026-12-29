import { addDays, weekday, weekDates, todayIn, streak, weekProgress, todayState, canEdit, defaultEnd, EDIT_WINDOW } from './streaks.js';

const ICONS = ['📖', '🏃', '🧘', '💧', '✍️', '🎸', '🥗', '😴', '💪', '🧹', '💻', '🌱'];
const DECOY_ICONS = ['🦄', '🛸', '🐙', '🥷', '🌮', '🦖', '🧙', '🪩', '🐝', '🎩'];
const ALIASES = [
  'Operation Waffle', 'Secret Moon Mission', 'Project Dancing Llama', 'The Noodle Protocol',
  'Agent Pickle', 'Quest of the Golden Spoon', 'Code Name: Marshmallow',
];
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const THEMES = { auto: '◐ Auto', light: '☀️ Light', dark: '🌙 Dark' };

let state = null;
let reveal = false;
let view = 'today';
let month = null; // 'YYYY-MM'
let filter = 'all';
let selected = null;

const $ = (id) => document.getElementById(id);

// Builds an element. Text is always added as text, never as HTML.
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key.startsWith('aria-')) element.setAttribute(key, value);
    else element[key] = value;
  }
  element.append(...children.filter((c) => c !== null && c !== false));
  return element;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function api(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No connection. Nothing was saved.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'That did not work');
  return data;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4000);
}

async function load() {
  try {
    try {
      state = await api('GET', reveal ? '/api/state?reveal=1' : '/api/state');
    } catch (error) {
      if (!reveal) throw error;
      reveal = false; // the session has ended
      state = await api('GET', '/api/state');
    }
    // Keep "today" right if you have travelled since signing in.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (state.owner && zone !== state.timezone) {
      await api('POST', '/api/timezone', { timezone: zone });
      state.timezone = zone;
      state.today = todayIn(zone);
    }
    render();
  } catch (error) {
    toast(error.message);
  }
}

function daysOf(taskId) {
  const days = {};
  for (const e of state.entries) if (e.task_id === taskId) days[e.date] = e.status;
  return days;
}

function setLocal(taskId, date, status) {
  state.entries = state.entries.filter((e) => e.task_id !== taskId || e.date !== date);
  if (status) state.entries.push({ task_id: taskId, date, status });
}

// Shows the change at once and undoes it if it could not be saved.
async function setDay(task, date, status) {
  const before = daysOf(task.id)[date] ?? null;
  setLocal(task.id, date, status);
  render();
  try {
    await api('PUT', `/api/tasks/${task.id}/days/${date}`, { status });
  } catch (error) {
    setLocal(task.id, date, before);
    render();
    toast(error.message);
  }
}

const editable = (task, date) => state.owner && !task.archived && canEdit(task, date, state.today);
const activeTasks = () => state.tasks.filter((t) => !t.archived);
const finished = (task) => task.end_date < state.today;
const running = (task) => task.start_date <= state.today && !finished(task);
const shortDate = (date) => new Date(`${date}T00:00:00Z`)
  .toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---- Screens ----

function render() {
  renderTools();
  $('main').replaceChildren(...(view === 'today' ? todayScreen() : calendarScreen()));
  $('tabs').replaceChildren(...['today', 'calendar'].map((name) =>
    h('button', {
      'aria-current': String(view === name),
      onclick: () => { view = name; render(); },
    }, name === 'today' ? 'Today' : 'Calendar')));
  $('account').replaceChildren(...(state.owner
    ? [h('a', { href: '/api/export', download: '' }, 'Export backup'), h('button', { onclick: signOut }, 'Sign out')]
    : [h('button', { onclick: signInDialog }, 'Sign in')]));
}

function renderTools() {
  const theme = document.documentElement.dataset.theme;
  $('tools').replaceChildren(...[
    state.owner && h('button', {
      'aria-pressed': String(reveal),
      title: 'Show or hide the real names',
      onclick: () => { reveal = !reveal; load(); },
    }, reveal ? '🙈 Hide' : '👁 Reveal'),
    h('button', {
      title: 'Change theme',
      onclick: () => {
        const names = Object.keys(THEMES);
        const next = names[(names.indexOf(theme) + 1) % names.length];
        document.documentElement.dataset.theme = next;
        localStorage.setItem('theme', next);
        renderTools();
      },
    }, THEMES[theme]),
  ].filter(Boolean));
}

function todayScreen() {
  const tasks = activeTasks().filter((t) => !finished(t));
  const ended = activeTasks().filter(finished);
  const states = tasks.map((t) => todayState(t, daysOf(t.id), state.today)).filter(Boolean);
  const done = states.filter((s) => s === 'done').length;

  let heading = `${done} of ${states.length} done today`;
  if (!tasks.length) heading = ended.length ? 'Nothing running' : 'No tasks yet';
  else if (!states.length) heading = 'Nothing due today 🌿';
  else if (done === states.length) heading = `${done} of ${states.length} done today 🎉`;

  return [
    h('h2', {}, heading),
    ...tasks.map(taskCard),
    state.owner && h('button', { class: 'wide', onclick: () => taskDialog() }, '+ New task'),
    ended.length > 0 && h('h2', {}, 'Finished'),
    ...ended.map(taskCard),
  ].filter(Boolean);
}

function taskCard(task) {
  const days = daysOf(task.id);
  const count = streak(task, days, state.today);
  const notes = [];
  if (finished(task)) notes.push(`Ended ${shortDate(task.end_date)}`);
  else if (!running(task)) notes.push(`Starts ${shortDate(task.start_date)}`);
  else {
    if (days[state.today] === 'skip') notes.push('Skipped today');
    else if (task.times_per_week < 7) {
      const { done, target } = weekProgress(task, days, state.today);
      notes.push(done >= target ? 'Done for the week' : `${done} of ${target} this week`);
    }
    notes.push(`until ${shortDate(task.end_date)}`);
  }

  return h('section', { class: 'task' },
    h('div', { class: 'row' },
      h('span', {}, task.icon),
      h('span', { class: 'name' }, task.name),
      h('span', { class: 'count' }, `${count} ${count === 1 ? 'day' : 'days'}`),
      state.owner && h('button', { 'aria-label': `More for ${task.name}`, onclick: () => menuDialog(task) }, '⋯'),
      state.owner && h('button', { class: 'soft', title: 'Delete', 'aria-label': `Delete ${task.name}`, onclick: () => deleteTask(task) }, '✕'),
    ),
    !finished(task) && h('div', { class: 'week' }, ...weekDates(state.today).map((date, i) => dayDot(task, days, date, i))),
    h('div', { class: 'soft' }, notes.join(' · ')),
  );
}

function dayDot(task, days, date, i) {
  const status = days[date];
  const off = date > state.today || date < task.start_date || date > task.end_date;
  const kind = status || (off ? 'off' : 'open');
  return h('button', {
    class: `${kind}${date === state.today ? ' today' : ''}`,
    disabled: !editable(task, date),
    'aria-label': `${task.name}, ${date}: ${status || 'not done'}`,
    'aria-pressed': String(status === 'done'),
    onclick: () => setDay(task, date, status === 'done' ? null : 'done'),
  }, h('span', { class: 'letter soft' }, LETTERS[i]), h('span', { class: 'dot' }));
}

function calendarScreen() {
  month ??= state.today.slice(0, 7);
  const first = `${month}-01`;
  const shown = filter === 'all' ? state.tasks : state.tasks.filter((t) => t.id === filter);
  const ids = new Set(shown.map((t) => t.id));

  const moveMonth = (step) => {
    month = addDays(first, step > 0 ? 32 : -1).slice(0, 7);
    selected = null;
    render();
  };

  const cells = LETTERS.map((l) => h('span', { class: 'letter soft' }, l));
  for (let i = 0; i < weekday(first); i++) cells.push(h('span'));
  for (let date = first; date.startsWith(month); date = addDays(date, 1)) {
    const here = state.entries.filter((e) => e.date === date && ids.has(e.task_id));
    const done = here.filter((e) => e.status === 'done').length;
    // One task: full colour when done. All tasks: darker with each one, up to four.
    const level = filter === 'all' ? Math.min(done, 4) : done * 4;
    const skipped = filter !== 'all' && here.some((e) => e.status === 'skip');
    cells.push(h('button', {
      class: `l${level}${date === selected ? ' selected' : ''}`,
      'aria-label': `${date}: ${done} done`,
      onclick: () => { selected = date; render(); },
    }, skipped ? '–' : String(Number(date.slice(8)))));
  }

  const select = h('select', {
    'aria-label': 'Task shown',
    onchange: (e) => { filter = e.target.value === 'all' ? 'all' : Number(e.target.value); render(); },
  },
    h('option', { value: 'all' }, 'All tasks'),
    ...activeTasks().map((t) => h('option', { value: String(t.id) }, `${t.icon} ${t.name}`)),
  );
  select.value = String(filter);

  const title = new Date(`${first}T00:00:00Z`)
    .toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return [
    h('div', { class: 'between' },
      h('button', { 'aria-label': 'Previous month', onclick: () => moveMonth(-1) }, '‹'),
      h('strong', {}, title),
      h('button', { 'aria-label': 'Next month', onclick: () => moveMonth(1) }, '›'),
    ),
    select,
    h('div', { class: 'month' }, ...cells),
    ...(selected ? dayDetail(selected, shown) : []),
  ];
}

function dayDetail(date, tasks) {
  const rows = tasks
    .map((task) => ({ task, status: daysOf(task.id)[date] }))
    .filter(({ task, status }) => status || (!task.archived && date >= task.start_date && date <= task.end_date && date <= state.today))
    .map(({ task, status }) => h('div', { class: 'task row' },
      h('span', {}, task.icon),
      h('span', { class: 'name' }, task.name),
      editable(task, date)
        ? h('button', { onclick: () => setDay(task, date, status === 'done' ? null : 'done') },
            status === 'done' ? '✅ Done' : '○ Mark done')
        : h('span', { class: 'soft' }, { done: '✅ Done', skip: 'Skipped' }[status] || 'Not done'),
      editable(task, date) &&
        h('button', { class: 'soft', onclick: () => setDay(task, date, status === 'skip' ? null : 'skip') },
          status === 'skip' ? 'Unskip' : 'Skip'),
    ));
  return [h('h2', {}, date), ...(rows.length ? rows : [h('p', { class: 'soft' }, 'Nothing recorded.')])];
}

// ---- Dialogs ----

function openDialog(...content) {
  $('dialog').replaceChildren(...content.filter(Boolean));
  $('dialog').showModal();
}
const closeDialog = () => $('dialog').close();

// A form that stays open and shows the message if saving fails.
function form(title, fields, submitLabel, onsubmit) {
  const error = h('p', { class: 'error', role: 'alert' });
  openDialog(h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        await onsubmit();
        closeDialog();
        await load();
      } catch (e) {
        error.textContent = e.message;
      }
    },
  },
    h('h2', {}, title),
    ...fields.filter(Boolean),
    error,
    h('div', { class: 'actions' },
      h('button', { type: 'button', onclick: closeDialog }, 'Cancel'),
      h('button', { type: 'submit', class: 'primary' }, submitLabel),
    ),
  ));
}

function signInDialog() {
  const input = h('input', { type: 'password', required: true, autocomplete: 'current-password' });
  form('Sign in', [h('label', {}, 'Passphrase', input)], 'Sign in', () =>
    api('POST', '/api/login', {
      passphrase: input.value,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }));
}

async function signOut() {
  try {
    await api('POST', '/api/logout');
    reveal = false;
    await load();
  } catch (error) {
    toast(error.message);
  }
}

function menuDialog(task) {
  const skipped = daysOf(task.id)[state.today] === 'skip';
  openDialog(h('div', { class: 'menu' },
    h('h2', {}, `${task.icon} ${task.name}`),
    running(task) && h('button', {
      onclick: () => { closeDialog(); setDay(task, state.today, skipped ? null : 'skip'); },
    }, skipped ? 'Undo skip' : 'Skip today (sick or away)'),
    h('button', { onclick: () => editTask(task.id) }, 'Edit'),
    h('button', {
      onclick: async () => {
        if (!confirm('Archive this task? It leaves your list but keeps its history.')) return;
        closeDialog();
        try {
          await api('PATCH', `/api/tasks/${task.id}`, { archived: true });
          await load();
        } catch (error) {
          toast(error.message);
        }
      },
    }, 'Archive'),
    h('button', { onclick: closeDialog }, 'Close'),
  ));
}

async function deleteTask(task) {
  if (!confirm(`Are you sure you want to delete this task?\n\n"${task.name}" and its history will be gone for good.`)) return;
  try {
    await api('DELETE', `/api/tasks/${task.id}`);
    if (filter === task.id) filter = 'all';
    await load();
  } catch (error) {
    toast(error.message);
  }
}

// Editing needs the real name, so fetch it just for this form.
async function editTask(id) {
  try {
    const full = await api('GET', '/api/state?reveal=1');
    closeDialog();
    taskDialog(full.tasks.find((t) => t.id === id));
  } catch (error) {
    toast(error.message);
  }
}

function iconPicker(choices, current) {
  const picker = h('div', { class: 'icons' });
  picker.value = current;
  const draw = () => picker.replaceChildren(...choices.map((icon) => h('button', {
    type: 'button',
    'aria-pressed': String(icon === picker.value),
    onclick: () => { picker.value = icon; draw(); },
  }, icon)));
  draw();
  return picker;
}

function taskDialog(task) {
  const name = h('input', { required: true, maxLength: 60, value: task?.name ?? '' });
  const icon = iconPicker(ICONS, task?.icon ?? ICONS[0]);
  const times = h('select', {},
    h('option', { value: '7' }, 'Every day'),
    ...[1, 2, 3, 4, 5, 6].map((n) => h('option', { value: String(n) }, `${n} ${n === 1 ? 'time' : 'times'} a week`)));
  const earliest = addDays(state.today, -EDIT_WINDOW);
  const start = h('input', {
    type: 'date', required: true, value: task?.start_date ?? state.today,
    min: task && task.start_date < earliest ? task.start_date : earliest,
  });
  const end = h('input', { type: 'date', required: true, value: task?.end_date ?? defaultEnd(state.today) });
  // A new task stays one month long until the end date is picked by hand.
  let endPicked = Boolean(task);
  end.addEventListener('input', () => (endPicked = true));
  start.addEventListener('input', () => {
    if (!endPicked && start.value) end.value = defaultEnd(start.value);
  });
  const hidden = h('input', { type: 'checkbox', checked: task?.hidden ?? false });
  const alias = h('input', { maxLength: 60, value: task?.alias ?? pick(ALIASES) });
  const aliasIcon = iconPicker(DECOY_ICONS, task?.alias_icon ?? pick(DECOY_ICONS));
  const disguise = h('div', { hidden: !hidden.checked }, h('label', {}, 'Pseudonym', alias), aliasIcon);
  hidden.addEventListener('change', () => (disguise.hidden = !hidden.checked));

  form(task ? 'Edit task' : 'New task', [
    h('label', {}, 'Name', name),
    icon,
    !task && h('label', {}, 'How often', times),
    h('label', {}, 'Start date', start),
    h('label', {}, 'End date', end),
    h('label', { class: 'check' }, hidden, 'Hide this task'),
    disguise,
  ], 'Save', () => {
    const fields = {
      name: name.value,
      start_date: start.value,
      end_date: end.value,
      icon: icon.value,
      hidden: hidden.checked,
      // Keep a saved disguise if the task is unhidden, but don't invent one.
      alias: hidden.checked ? alias.value : task?.alias,
      alias_icon: hidden.checked ? aliasIcon.value : task?.alias_icon,
    };
    return task
      ? api('PATCH', `/api/tasks/${task.id}`, fields)
      : api('POST', '/api/tasks', { ...fields, times_per_week: Number(times.value) });
  });
}

// Pick up a new day, or changes from another device, on return to the tab.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});

load();
