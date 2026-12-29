import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, weekday, todayIn, streak, weekProgress, todayState, canEdit, defaultEnd } from '../public/streaks.js';

const MON = '2027-01-04'; // a Monday
const FAR = '2099-12-31';
const daily = { times_per_week: 7, start_date: MON, end_date: FAR };
const thrice = { times_per_week: 3, start_date: MON, end_date: FAR };

// marks('dd.s', MON): d = done, s = skip, . = nothing
function marks(pattern, from = MON) {
  const days = {};
  [...pattern].forEach((c, i) => {
    if (c === 'd') days[addDays(from, i)] = 'done';
    if (c === 's') days[addDays(from, i)] = 'skip';
  });
  return days;
}

test('date helpers', () => {
  assert.equal(weekday(MON), 0);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('today follows the time zone', () => {
  const now = new Date('2027-01-04T20:00:00Z');
  assert.equal(todayIn('Asia/Kolkata', now), '2027-01-05');
  assert.equal(todayIn('America/New_York', now), '2027-01-04');
});

test('daily: counts days done, today not yet missed', () => {
  assert.equal(streak(daily, marks('ddd'), addDays(MON, 3)), 3);
});

test('daily: a missed past day resets', () => {
  assert.equal(streak(daily, marks('dd.d'), addDays(MON, 3)), 1);
  assert.equal(streak(daily, marks('dd.'), addDays(MON, 3)), 0);
});

test('daily: a skip neither adds nor breaks', () => {
  assert.equal(streak(daily, marks('ddsd'), addDays(MON, 3)), 3);
});

test('weekly: the table in the plan (3, 6, 0, 3)', () => {
  const days = marks('ddd....' + 'ddd....' + 'dd.....' + 'ddd....');
  const sundays = [6, 13, 20, 27].map((n) => addDays(MON, n));
  // Week 3 is short, so it shows 0 on the following Monday.
  assert.equal(streak(thrice, days, sundays[0]), 3);
  assert.equal(streak(thrice, days, sundays[1]), 6);
  assert.equal(streak(thrice, marks('ddd....ddd....dd.....'), addDays(MON, 21)), 0);
  assert.equal(streak(thrice, days, sundays[3]), 3);
});

test('weekly: a short week only resets once it is over', () => {
  const days = marks('ddd....dd');
  assert.equal(streak(thrice, days, addDays(MON, 13)), 5);
  assert.equal(streak(thrice, days, addDays(MON, 14)), 0);
});

test('weekly: extra days do not add', () => {
  assert.equal(streak(thrice, marks('ddddd'), addDays(MON, 6)), 3);
});

test('weekly: skips lower the target only when too few days are left', () => {
  // Two skips leave 5 days, so the target stays 3.
  assert.equal(weekProgress(thrice, marks('ss'), MON).target, 3);
  // Five skips leave 2 days, so the target is 2.
  assert.equal(weekProgress(thrice, marks('sssssdd'), MON).target, 2);
  assert.equal(streak(thrice, marks('sssssdd'), addDays(MON, 7)), 2);
});

test('weekly: first week is limited to the days left', () => {
  const late = { times_per_week: 3, start_date: addDays(MON, 5), end_date: FAR }; // Saturday
  assert.equal(weekProgress(late, {}, late.start_date).target, 2);
  assert.equal(streak(late, marks('dd', late.start_date), addDays(MON, 7)), 2);
});

test('weekly: streak carries across a year end', () => {
  const task = { times_per_week: 1, start_date: '2026-12-28', end_date: FAR };
  const days = { '2026-12-30': 'done', '2027-01-05': 'done' };
  assert.equal(streak(task, days, '2027-01-06'), 2);
});

test('today line', () => {
  const fri = addDays(MON, 4);
  assert.equal(todayState(daily, {}, fri), 'due');
  assert.equal(todayState(daily, marks('....d'), fri), 'done');
  assert.equal(todayState(daily, marks('....s'), fri), null);
  assert.equal(todayState(thrice, marks('dd'), fri), 'due');
  assert.equal(todayState(thrice, marks('ddd'), fri), null); // target met earlier
  assert.equal(todayState(thrice, marks('dd..d'), fri), 'done'); // met today
});

test('editing: today and 7 days back, not before the task began', () => {
  const task = { start_date: MON, end_date: FAR };
  const today = addDays(MON, 10);
  assert.equal(canEdit(task, today, today), true);
  assert.equal(canEdit(task, addDays(today, -7), today), true);
  assert.equal(canEdit(task, addDays(today, -8), today), false);
  assert.equal(canEdit(task, addDays(today, 1), today), false);
  assert.equal(canEdit(task, addDays(MON, -1), MON), false);
});

test('default end date is one month on', () => {
  assert.equal(defaultEnd('2027-01-04'), '2027-02-03');
  assert.equal(defaultEnd('2027-01-01'), '2027-01-31');
  assert.equal(defaultEnd('2027-01-31'), '2027-02-28');
  assert.equal(defaultEnd('2026-12-28'), '2027-01-27');
});

test('a part week at the end counts towards the full streak', () => {
  const task = { ...thrice, end_date: addDays(MON, 8) }; // ends on the second Tuesday
  const days = marks('ddd....dd');
  assert.equal(weekProgress(task, days, addDays(MON, 7)).target, 2);
  assert.equal(streak(task, days, addDays(MON, 30)), 5);
  // Missing the shortened target drops it once the end date has passed.
  assert.equal(streak(task, marks('ddd....d'), addDays(MON, 8)), 4);
  assert.equal(streak(task, marks('ddd....d'), addDays(MON, 9)), 0);
});

test('nothing outside the dates counts', () => {
  const task = { ...daily, end_date: addDays(MON, 2) };
  assert.equal(streak(task, marks('ddddd'), addDays(MON, 10)), 3);
  assert.equal(todayState(task, {}, addDays(MON, 3)), null);
  assert.equal(canEdit(task, addDays(MON, 3), addDays(MON, 4)), false);
  const future = { ...daily, start_date: addDays(MON, 7) };
  assert.equal(streak(future, {}, MON), 0);
  assert.equal(todayState(future, {}, MON), null);
});
