# Deployment

## Requirements

- Node.js 22 or newer
- pnpm 10
- PostgreSQL 16

## Environment (`apps/api/.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `MASTER_KEY` | 32-byte key, base64 or hex, used to encrypt two-step secrets. Required in production. Generate one with `openssl rand -base64 32` |
| `PORT` | API port. Default 4000 |
| `BACKUP_DIR` | Folder for encrypted database backups. Put it on separate storage. Default `./backups` |
| `BACKUP_KEY` | 32-byte key, base64, for backup files. If unset it is derived from `MASTER_KEY`. Keep a copy off the server |
| `REALTIME_BUS` | Set to `postgres` when running more than one API instance, so live notifications reach everyone |
| `BACKGROUND_JOBS` | Set to `false` on every API instance except one |
| `WEB_ORIGIN` | Public URL of the web app. Used in sign-in links and CORS |
| `COOKIE_SECURE` | Set to `true` behind HTTPS |
| `PUBLIC_API_ORIGIN` | Public origin of the API, if different from `WEB_ORIGIN`. Used for the SampGuard redirect URI and events URL |
| `SYSTEM_SMTP_HOST`, `SYSTEM_SMTP_PORT`, `SYSTEM_SMTP_USER`, `SYSTEM_SMTP_PASSWORD`, `SYSTEM_SMTP_FROM`, `SYSTEM_SMTP_SECURE` | Optional platform mail server, used when none is saved under **Console > Email**. Host and `FROM` are both needed. New clients can only be invited when one of the two works |
| `SMTP_EHLO_NAME` | Optional name the server gives itself when it talks to a mail server. Default: the domain of `WEB_ORIGIN` |
| `SITE_SUPPORT_EMAIL` | Where enquiries of the public website go. Used until another address is saved under **Console > Public website > Settings**. `docker-compose-prod.yml` sets `bidsupport@sampledge.com` |
| `CONSOLE_HOST` | Optional. Host name for the Console only (for example `console.example.com`). Console pages then return 404 on every other host, and the Console host serves nothing else. Set it for the web app |
| `CONSOLE_ALLOWED_IPS` | Optional. Comma-separated IPs or IPv4 CIDR ranges allowed to sign in to and use the Console |
| `MASTER_CONSOLE_KEYS` | Optional. Public key of the Master Samp Console. Empty means the connection is off. See [MASTER-CONSOLE.md](MASTER-CONSOLE.md) |
| `CONSOLE_SESSION_HOURS` | Console session length. Default 8 |
| `CONSOLE_IDLE_MINUTES` | Console idle timeout. Default 30 |

For the web app, set `API_URL` to the API's internal URL. Default `http://localhost:4000`.

For containers (gateway, web, api, db) see [DOCKER.md](DOCKER.md).

## Steps

```bash
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
node apps/api/dist/main.js        # API
pnpm --filter @sampbidx/web start  # web
```

## Upgrading to the four-role model

**Before:** stop the API, then back up the database (`pg_dump -Fc "$DATABASE_URL" > before-roles.dump`, or Console > Backups) and check that the file can be read (`pg_restore -l before-roles.dump`).

**Upgrade:** `pnpm db:migrate`, then start the new API and web together. Three migrations run and no record is deleted:

| Migration | What it does |
| --- | --- |
| `20261224120000_universal_roles` | Super administrators become Super Admins, people of Bid Manager workspaces Admins, everyone else Members. Workspaces become teams. Everyone keeps the access they had. The oldest active Super Admin becomes the primary one |
| `20261224180000_account_invitations` | Existing accounts count as activated. Adds activation links and delivery details, and corrects SMTP encryption settings that did not fit their port |
| `20261224190000_subscription_expiry` | Adds the stages of a subscription's end ([SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)). Clients already past their end date stay locked. Others get 7 days of grace after their end date; before, they were closed at once |

People who could not sign in before because their workspace was archived or missing become **Inactive**, so they use no place.

**After:**

1. Open **Console > Email**, press **Test connection and sign-in**, then **Send test email**. New people and new clients are invited by email, so this must work.
2. Per client, look at **People** and **Roles and access**. Old addresses (`/super`, `/manager`, `/exec`) lead to the new pages.
3. Open **Console > Subscription end** and check the default rules: reminder days, grace days, lock behaviour and wording. Reminders go out by themselves from the first minute.

**Going back:** stop the API, then run the scripts in this order and start the previous version:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f apps/api/prisma/rollback/20261224190000_subscription_expiry.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f apps/api/prisma/rollback/20261224180000_account_invitations.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f apps/api/prisma/rollback/20261224120000_universal_roles.sql
```

Records stay. Lost are access for single people and role changes made since the upgrade; archived accounts and organisations become suspended; people who never activated need a password reset; clients in their grace period are closed. Restoring the backup is the exact way back.

The bundled nginx configuration allows 115 MB on the onboarding routes. If another proxy sits in front, raise its upload limit for `/api/v1/hooks/onboarding/` and `/api/onboarding/` too.

## Upgrading to the dashboards

`pnpm db:migrate`, then start the new API and web together. The migration `20261226120000_dashboards_tat` adds columns, tables and indexes, lets a project exist without a bid, and keeps every record. To return to the previous version, read and run `apps/api/prisma/rollback/20261226120000_dashboards_tat.sql` after a backup. Existing bids get no turnaround time by themselves. See [DASHBOARDS.md](DASHBOARDS.md).

## Upgrading to the Revenue & Performance Hub

`pnpm db:migrate`, then start the new API and web together. The migration `20261227200000_performance_hub` adds tables, columns and rights and keeps every record. To return to the previous version, read and run `apps/api/prisma/rollback/20261227200000_performance_hub.sql` after a backup; it removes the directory, revenue entries, statements, targets and rankings.

Afterwards:

1. Fill the Relationship Owner Directory: **Revenue & Performance Hub > Relationship Owner Directory > Add several**, or **+** beside the field in the bid form. Or set `RELATIONSHIP_OWNERS="organisation-address=First Person;Second Person"` before the start: the names are added once, only while the directory is empty.
2. Link each name with the person's account, so that they see their own figures.
3. Give existing bids an owner under **Business ownership > Bids without an owner**. Nothing is guessed.

See [PERFORMANCE-HUB.md](PERFORMANCE-HUB.md).

## Sign-in addresses

- Super Admins, Admins and Members share `/login` and one application (`/app`). The menu shows what each person may use.
- The Console has its own address, `/console/login`, which is not linked from the application. Set `CONSOLE_HOST` to move it to a separate domain.

## First sign-in

1. Start the API once. The log prints `One-time code: SETUP-…` and the setup page address.
2. Open `/console/setup`, enter the code, **your own email**, your full name and a password. There is no built-in Console email: the email you enter here is the one you use on `/console/login` afterwards.
3. You are signed straight in. To add two-step verification, open **Console Settings** (or **My Security**), scan the QR code with an authenticator app and enter its 6-digit code.
4. Create plans, then clients. First connect the platform mail server under **Email** and send a test email. Each new client gets a sign-in address (`/w/<slug>`), and its primary Super Admin receives an invitation with an activation link by email. No password is shown or sent.

If the setup code is lost or expires, restart the API or run `pnpm --filter @sampbidx/api console:setup-code`. After setup, a forgotten Console password can be reset from **Forgot password?** on the Console sign-in (needs the platform mail server) or with `pnpm --filter @sampbidx/api owner:reset-password` on the server.

## Fresh start (new Console Admin)

Use this when you want to remove the current Console Admin and create a new one with a different email (for example,
servers that still have the Console Admin from an older release, which used a fixed built-in email).

- **Automatic on upgrade.** The migration `20261219140000_fresh_console_admin` removes the old Console Admin account,
  its sessions, sign-in codes and Console sign-in history, and reopens `/console/setup`. After deploying, read the new
  setup code from the API log and complete setup with your own email.
- **Any time later, with shell access:** `pnpm --filter @sampbidx/api console:reset`
  (in Docker: `docker compose -f docker-compose-prod.yml exec api node dist/cli/console-reset.js --yes`).
  It removes every Console Admin account, reopens `/console/setup` and prints a new one-time setup code.
- **Any time later, without shell access:** set `CONSOLE_RESET_TOKEN` to any new value (for example today's date) and
  restart the API. The reset runs once for that value and the new setup code appears in the API log. Leaving the
  variable set does not reset again; set a different value to reset again.

Client organisations, their users and all their data are never touched by a reset. The audit log is append-only and keeps
its history, including a `platform.console_reset` entry.
