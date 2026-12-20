# Deploying to Cloudflare

You do this once on your own Cloudflare account. It takes about 15 minutes and stays on the Free plan. Every command runs from the project folder. They work the same in PowerShell, Terminal or Git Bash.

> The project is built and tested up to this point. Nothing has been deployed, committed or pushed for you.

## Before you start

- A free Cloudflare account.
- The checks pass on this machine:
  ```bash
  npm run typecheck
  npm run lint
  npm test
  npm run test:e2e
  ```
- Sign Wrangler in to your account (this opens a browser):
  ```bash
  npx wrangler login
  ```

## 1. Create the database

```bash
npx wrangler d1 create tracktuition
```

It prints a `database_id`. Open `wrangler.jsonc` and replace the placeholder `00000000-0000-0000-0000-000000000000` with that id. Keep `database_name` as `tracktuition`, because the npm scripts use that name.

## 2. Set the two secrets

Secrets live in Cloudflare, never in a file.

**Password.** Choose the password you'll unlock the app with (10+ characters; a long phrase is best). Make its hash:

```bash
npm run hash-password
```

It asks for the password twice (hidden) and prints a line starting with `pbkdf2$100000$`. Store that line as a secret (paste it when asked):

```bash
npx wrangler secret put PASSWORD_HASH
```

**Session secret.** A random value used to key the lockout records:

```bash
npm run hash-password -- --secret
npx wrangler secret put SESSION_SECRET
```

Never set `ALLOW_TEST_CLOCK` in production. It exists only in your local `.dev.vars`, so tests can pick "today".

## 3. Create the tables

```bash
npm run db:migrate:remote
```

This applies `migrations/0001_init.sql` to the production database. Wrangler remembers which migrations have run, so it's safe to run again.

## 4. Deploy

```bash
npm run deploy
```

This builds the app and the Worker, then uploads both. Wrangler prints the address, for example `https://track-your-tution.<your-subdomain>.workers.dev`. Open it, unlock with your password, and check Home loads.

Optional: add a custom domain in the Cloudflare dashboard (Workers & Pages → the worker → Settings → Domains & Routes). The `__Host-` session cookie works on any HTTPS host.

## 5. Install it on your phone

- **iPhone (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** ⋮ menu → **Install app**.

It opens full screen, with shortcuts to Salary, Unpaid and Add a student (long-press the icon on Android).

## 6. First use

1. Add your current students (**Students → New**). A past start date fills in every month since then as unpaid, so mark the ones already paid on **Salary**.
2. Enter past records: open `tools/history-entry.html` on your computer, fill it in, press **Done**, copy the CSV, then **Settings → Import history → Preview → Confirm**.
3. Take a first backup: **Settings → Export JSON**.

## Updating later

After changing the code:

```bash
npm run typecheck && npm test
npm run db:migrate:remote   # only if a new file was added to migrations/
npm run deploy
```

Open phones show "A new version is ready · Reload".

To go back to the previous version:

```bash
npx wrangler rollback
```

A rollback doesn't undo a database migration. Write migrations that add things, not ones that remove them.

## Backups

| How | Command / place | Restores |
|---|---|---|
| JSON export | **Settings → Export JSON** | A readable copy of everything except sessions and the password. Keep one monthly. |
| SQL dump | `npx wrangler d1 export tracktuition --remote --output backup.sql` | The whole database: `npx wrangler d1 execute tracktuition --remote --file backup.sql` into an empty database |
| D1 Time Travel | `npx wrangler d1 time-travel restore tracktuition --timestamp <ISO time>` | The database as it was at a recent point in time (check Cloudflare's D1 docs for how far back your plan allows) |

`backup*.sql` and `backup*.json` are gitignored, so a dump in the project folder won't end up in a commit.

## Watching it

- Live logs: `npx wrangler tail`. The Worker logs JSON events such as `login_failed` (with the attempt count), `login_ok`, `logout_all`, `password_changed`, `csrf_blocked` and `unhandled_error`. It never logs passwords, tokens or money data.
- If the daily D1 free limit is ever reached, the app says so and it resets at 6 AM Dhaka time.

## Notes

- **Signed out everywhere, or forgot the password?** Make a new hash with `npm run hash-password`, store it with `npx wrangler secret put PASSWORD_HASH`, then remove the in-app override:
  ```bash
  npx wrangler d1 execute tracktuition --remote --command "DELETE FROM settings WHERE key = 'password_hash'"
  ```
  (A password changed in **Settings** is stored in the database and takes priority over the secret.)
- **`@cloudflare/vite-plugin` is pinned to `~1.72.3`.** Version 2 moves configuration to `cloudflare.config.ts` and stops reading `wrangler.jsonc`. Upgrade only together with that migration.
- `compatibility_date` in `wrangler.jsonc` is `2026-12-15`. Move it forward deliberately and re-run the tests when you do.
