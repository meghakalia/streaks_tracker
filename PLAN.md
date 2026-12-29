# Streaks App: Plan for the first version

A small, calm web app for keeping streaks, used from a phone or a desktop.

## 1. What it does

- Add a task with a name, an icon and how often: **every day** or **1 to 6 times a week**.
- Each task runs from a start date to an end date, one month by default.
- Tick tasks off and see each task's streak next to its name.
- See today's progress at the top ("2 of 3 done today").
- See a month calendar, for all tasks or one.
- Skip a day when you're sick or away.
- Hide sensitive tasks behind a playful pseudonym and decoy icon.
- Share the link: visitors can look, but only you can change anything.

**Not in this version:** friends and accounts, reminders, offline use, amounts (pages, minutes), fixed weekdays.

## 2. Screens

**Today** (the home screen)

```
  Streaks                          👁   ◐

  1 of 2 done today

  📖  Read a book            11 days    ⋯
      M  T  W  T  F  S  S
      ●  ●  ●  ●  ·  ·  ·

  🛸  Operation Waffle        8 days    ⋯
      ●  ○  ●  ○  ·  ·  ·     2 of 3 this week

  + New task

  Today   Calendar
```

- `●` done, `○` not done, `–` skipped, `·` still to come.
- Tap a dot to mark that day done, and tap again to undo.
- `⋯` opens: Skip today, Edit, Archive. Archiving removes a task from the list but keeps its history.
- 👁 reveals real names (only when signed in). ◐ switches Auto, Light or Dark.

**Calendar:** one month at a time. A darker day means more tasks done. A filter narrows it to one task. Tap a day to see or change it.

**New task** (opened from the bottom of the list): name, icon, how often, and a "Hide this task" switch. Turning the switch on suggests a pseudonym and decoy icon, which you can change.

## 3. Rules

### Streaks

A streak counts **days done**. Weeks run Monday to Sunday.

- **Every day:** each day done adds 1. A past day that was neither done nor skipped resets the streak to 0.
- **N times a week:** each day done adds 1, up to N a week. If a week ends with fewer than N, the streak drops to 0.
- Today is never counted as missed until it's over.

| Week (3 times a week) | Days done | Streak at end of week |
|---|---|---|
| 1 | 3 | 3 |
| 2 | 3 | 6 |
| 3 | 2 | 0 |
| 4 | 3 | 3 |

- A skipped day neither adds nor breaks. In a weekly task it lowers the target only if too few days are left: the target is the smaller of N and the days not skipped.
- In the week a task is created, the target is also limited to the days left, including that day.
- You can change today and the 7 days before it, but nothing before the task was created. Streaks are recalculated from the record, so filling in a forgotten day repairs the streak.
- "Today" follows your time zone, including for people viewing your link.

### Start and end dates

- Both days are included. The default start is today, and the default end is one month later.
- The start can be up to 7 days ago, or in the future. It can't be moved past a day already recorded.
- Days done in a first or last part week count towards the full streak. That week's target is limited to the days inside the dates.
- After the end date the streak is frozen and the task moves to "Finished". If the last week fell short, the streak is 0.
- You can change the end date later. Extending a finished task counts the days in between as missed, apart from those you can still fill in.

### "Done today" line

- A daily task always counts.
- Only tasks running today are counted.
- A weekly task counts until its weekly target is met. After that it shows "done for the week" and leaves the total. On the day you meet the target, it still counts as done.
- A task skipped today is left out.

### Hidden tasks

- Each hidden task stores both the real name and icon and the pseudonym and decoy icon. That record is your dictionary for later features.
- The app always opens with pseudonyms showing, even when you're signed in. The eye button reveals the real ones until you reload.
- The server sends real names and icons only when you're signed in and have pressed the eye. They aren't tucked away in the page for visitors to find.
- **Limits:** visitors still see the streak and which days you did it. A pseudonym that hints at the task gives it away. The real name is readable to anyone with access to your database.
- Visitors see the names of tasks that are *not* hidden. The app asks search engines not to list it.

## 4. Technology

| Part | Choice | Why |
|---|---|---|
| Pages | Plain HTML, CSS and JavaScript | No framework and no build step |
| Server | A Cloudflare Worker | Serves the pages and a small API in one place |
| Database | Cloudflare D1 (SQLite) | Keeps your data, free at this size |
| Icons | Emoji | Nothing to download, look good on phones |
| Tests | Node's built-in test runner | No extra library |

**One new dependency:** `wrangler`, Cloudflare's command-line tool, to run the app locally and publish it. It needs Node.js.

### Data

```
users    id, name, timezone
tasks    id, user_id, name, icon, alias, alias_icon, hidden,
         times_per_week (7 = every day), start_date, end_date, archived_at
entries  task_id, date, status (done | skip)     one row per task per day
login_attempts   ip, time
```

There is only one user for now. Because every task already has a `user_id`, adding friends later won't mean rebuilding the data. Streaks are calculated from `entries` rather than stored, so they can't drift out of step.

### API

| Request | Who | Does |
|---|---|---|
| `GET /api/state` | anyone | Tasks and entries, hidden ones disguised |
| `GET /api/state?reveal=1` | you | The same, with real names |
| `POST /api/login`, `/api/logout` | you | Sign in and out |
| `POST /api/tasks`, `PATCH /api/tasks/:id` | you | Add, edit, archive |
| `PUT /api/tasks/:id/days/:date` | you | Set done, skip or clear |
| `GET /api/export` | you | Download a backup |

### Sign-in

One long passphrase, stored as a Cloudflare secret (never in the code). Signing in sets a secure cookie that lasts 90 days, so your phone stays signed in. Repeated wrong guesses are blocked for a while.

### Files

```
public/      index.html, style.css, app.js, streaks.js, manifest and app icon
src/         worker.js (API and sign-in)
test/        streaks.test.js, api.test.js
schema.sql
wrangler.toml
```

All the date and streak logic lives in `streaks.js`, with no screen code, so it can be tested on its own.

## 5. Look

Lots of white space, one accent colour, large tap targets. Light or dark follows your device, with a switch to override it. On a phone you can add it to the home screen so it opens like an app.

## 6. Build steps

| Step | Build | How we check it |
|---|---|---|
| 1 | Streak and "done today" rules | Automated tests, including the table above, skips, first week and year end |
| 2 | Database and API, running on your computer | Automated tests; data is still there after a restart |
| 3 | Today screen and new task | You try it on desktop and at phone width |
| 4 | Calendar | Dates line up with the Today screen |
| 5 | Sign-in and hidden tasks | Signed out, no real name appears in any response and no change is accepted |
| 6 | Publish | Tick on your phone, see it on your laptop |

If a change can't be saved (no signal, say), the app says so and undoes the tick, so the screen never shows something that wasn't stored.

## 7. Hosting and cost

**Recommendation: Cloudflare Workers with D1, on the free plan.** Expected cost: $0.

- You get a free web address ending in `workers.dev`.
- The free plan allows 100,000 requests a day, and serving the pages themselves doesn't count towards that.
- D1's free plan allows 500 MB per database, far more than this app needs.
- D1 can restore your data to an earlier point within the last 7 days. The export button covers anything older.
- Optional: your own domain name, roughly $10 to $15 a year (an estimate, not checked).

**Why not others:** Supabase pauses free projects after 7 days without use. Render's free web services lose local files and are slow to wake. Fly.io no longer has a free tier for new accounts.

Limits were checked in December 2026 and can change: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

## 8. Later

Friends would add real accounts, a choice of what each friend can see, and a friends view. The `user_id` on tasks and the server-side hiding are the groundwork. Nothing else is built for it now.

## 9. One thing to confirm

**How often** a task repeats is fixed once it's created. Changing it would mean deciding how to recount old weeks. To change it, you'd archive the task and add a new one, which starts from 0. If you'd rather edit it and keep the streak, we can add that.
