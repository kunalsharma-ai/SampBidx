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
| `SYSTEM_SMTP_HOST`, `SYSTEM_SMTP_PORT`, `SYSTEM_SMTP_USER`, `SYSTEM_SMTP_PASSWORD`, `SYSTEM_SMTP_FROM`, `SYSTEM_SMTP_SECURE` | Platform mail server for sign-in codes, password resets and sign-up verification. Without it, codes go only through an organisation's own connected mail server |
| `CONSOLE_HOST` | Optional. Host name for the Console only (for example `console.example.com`). Console pages then return 404 on every other host, and the Console host serves nothing else. Set it for the web app |
| `CONSOLE_ALLOWED_IPS` | Optional. Comma-separated IPs or IPv4 CIDR ranges allowed to sign in to and use the Console |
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

## Sign-in addresses

- Workspaces (Super, Bid Manager, Bid Executive) share `/login`. The server sends each person to their own workspace after sign-in.
- The Console has its own address, `/console/login`, which is not linked from any workspace page. Set `CONSOLE_HOST` to move it to a separate domain.

## First sign-in

1. Start the API once. The log prints `One-time code: SETUP-…` and the setup page address.
2. Open `/console/setup`, enter the code, your name and a password. Setup does not ask for an email: the Console Admin is always created on the authorised Console login, and that is the email you use on `/console/login` afterwards.
3. You are signed straight in. To add two-step verification, open **Console Settings** (or **My Security**), scan the QR code with an authenticator app and enter its 6-digit code.
4. Create plans, then clients. Each new client gives you a sign-in link (`/w/<slug>`), a username and a temporary password for its administrator.

If the setup code is lost or expires, restart the API or run `pnpm --filter @sampbidx/api console:setup-code`. After setup, a forgotten Console password can be reset from **Forgot password?** on the Console sign-in (needs the platform mail server) or with `pnpm --filter @sampbidx/api owner:reset-password` on the server.
