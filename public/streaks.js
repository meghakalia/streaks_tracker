// Date and streak rules. No screen or database code here.
// Dates are 'YYYY-MM-DD' strings. A task is { times_per_week, start_date,
// end_date }, where 7 means every day. Both dates are included. `days` maps a date to 'done' or 'skip'.

export const EDIT_WINDOW = 7;

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 0 = Monday ... 6 = Sunday
export function weekday(date) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function weekDates(date) {
  const monday = addDays(date, -weekday(date));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function todayIn(timeZone, now = new Date()) {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

// One month from the start: 4 Jan ends 3 Feb. 31 Jan ends on the last day of Feb.
export function defaultEnd(start) {
  const [year, month, day] = start.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const next = new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
  return day > lastDay ? next : addDays(next, -1);
}

const inRange = (task, date) => date >= task.start_date && date <= task.end_date;

export function weekProgress(task, days, date) {
  const open = weekDates(date).filter((d) => inRange(task, d));
  const done = open.filter((d) => days[d] === 'done').length;
  const skipped = open.filter((d) => days[d] === 'skip').length;
  return { done, target: Math.min(task.times_per_week, open.length - skipped) };
}

export function streak(task, days, today) {
  return task.times_per_week === 7
    ? dailyStreak(task, days, today)
    : weeklyStreak(task, days, today);
}

function dailyStreak(task, days, today) {
  let count = 0;
  for (let d = task.start_date; d <= today && d <= task.end_date; d = addDays(d, 1)) {
    if (days[d] === 'done') count += 1;
    else if (days[d] !== 'skip' && d < today) count = 0;
  }
  return count;
}

function weeklyStreak(task, days, today) {
  let count = 0;
  for (let monday = weekDates(task.start_date)[0]; monday <= today && monday <= task.end_date; monday = addDays(monday, 7)) {
    const { done, target } = weekProgress(task, days, monday);
    count += Math.min(done, task.times_per_week);
    const sunday = addDays(monday, 6);
    const over = (sunday < task.end_date ? sunday : task.end_date) < today;
    if (over && done < target) count = 0;
  }
  return count;
}

// How a task counts in "x of y done today": 'done', 'due' or null (left out).
export function todayState(task, days, today) {
  if (!inRange(task, today) || days[today] === 'skip') return null;
  if (days[today] === 'done') return 'done';
  if (task.times_per_week === 7) return 'due';
  const { done, target } = weekProgress(task, days, today);
  return done < target ? 'due' : null;
}

export function canEdit(task, date, today) {
  return date <= today && date >= addDays(today, -EDIT_WINDOW) && inRange(task, date);
}
