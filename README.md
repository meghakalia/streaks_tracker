# Streaks

A small web app for personal streaks. See `PLAN.md` for the rules and design.

## Run it on your computer

```sh
npm install
printf 'PASSPHRASE=choose-something-long\nSESSION_SECRET=%s\n' "$(openssl rand -hex 32)" > .dev.vars
npm run db:local
npm run dev        # then open http://localhost:8787
```

## Test

```sh
npm test
```

## Publish to Cloudflare (first time)

```sh
npx wrangler login
npx wrangler d1 create streaks         # copy the printed database_id into wrangler.toml
npm run db:remote
npm run deploy
npx wrangler secret put PASSPHRASE     # use a long one that you use nowhere else
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
```

After that, `npm run deploy` publishes changes.
