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

For the web app, set `API_URL` to the API's internal URL. Default `http://localhost:4000`.

## Steps

```bash
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
node apps/api/dist/main.js        # API
pnpm --filter @sampbidx/web start  # web
```

## First sign-in

1. Start the API once. The log prints `Temporary password: …` for `bids@frequentresearch.com`.
2. Open `/console/login`, sign in with that password, and create your own.
3. Turn on two-step sign-in under **My Security**.
4. Create plans, then clients. Each new client gives you a sign-in link (`/w/<slug>`), a username and a temporary password for its administrator.

If the temporary password is lost or expires, run `pnpm --filter @sampbidx/api owner:reset-password` on the server.
