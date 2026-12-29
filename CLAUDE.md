# Streaks App

A simple web app for keeping track of personal streaks.

These are defaults, not strict rules. The app will grow, so change this file when the plan changes.

## Principles
- **Simple tech over fancy tech.** Pick the most basic tool that does the job. Add a framework, library or build step only when it clearly makes things easier.
- **Simple over verbose.** Write short, readable code. Avoid abstractions and options that nothing uses yet.
- **Verifiable.** Every change should come with a way to check that it works. Keep logic such as date and streak calculations separate from the UI so it can be tested on its own.
- **Room to grow.** Keep the code easy to extend, but don't build future features in advance.

## Future ideas (do not implement yet)
- Share streaks with friends for accountability. Keep this in mind when choosing how data is structured and stored, so it can be added without a rewrite.

## Working together
- For larger changes, outline the plan before writing code.
- Mention any new dependency and why it is needed.
- Install everything locally in this project, never globally.
- After a change, say how it was checked, or that it wasn't.

## Decisions
`PLAN.md` holds the features, streak rules and design. In short:

- Plain HTML, CSS and JavaScript with no build step. A Cloudflare Worker and D1 database.
- Streak and date rules live in `public/streaks.js`, with no screen or database code.
- A hidden task's real name must never reach anyone who isn't signed in.

## Layout
- `public/`: screens and streak rules
- `src/worker.js`: API and sign-in
- `schema.sql`: database tables
- `test/`: tests

## Commands
- `npm test`: run the tests
- `npm run db:local`, then `npm run dev`: run locally (needs `.dev.vars`, see `README.md`)
