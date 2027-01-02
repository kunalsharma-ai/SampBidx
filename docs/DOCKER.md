# Docker

SampBidX runs as four containers built from the one multi-stage `Dockerfile`.

| Service | Image | Listens on (inside Docker only) |
| --- | --- | --- |
| `gateway` | `registry.sampledge.com/samp-bidx/gateway:1.0.0` (nginx) | 80 |
| `web` | `registry.sampledge.com/samp-bidx/web:1.0.0` (Next.js standalone) | 3000 |
| `api` | `registry.sampledge.com/samp-bidx/api:1.0.0` (NestJS, runs migrations on start) | 4000 |
| `db` | `registry.sampledge.com/samp-bidx/db:1.0.0` (PostgreSQL 16) | 5432 |

## Network policy

- No service publishes a port (`ports:` is never used).
- All services share the `samp-bidx` network and reach each other by service name.
  It is not marked `internal: true`, because the API must reach mail servers, SampGuard and other integrations.
- Only `gateway` also joins the external `publicweb` network. Your edge proxy (TLS) on that network forwards to `gateway:80`
  (in the dev stack the container is named `samp-bidx-gateway`).
- Routing on one domain: `[domain]/api/*` goes to `api`, everything else (`[domain]/*`) goes to `web`.
  Because of this, only `WEB_ORIGIN` is needed: the API derives its public URLs (SampGuard redirect and events URL, webhook and OAuth callbacks) as `WEB_ORIGIN/api/...`. `PUBLIC_API_ORIGIN` is only for setups that host the API on a different domain.
- The gateway trusts `X-Forwarded-For` / `X-Forwarded-Proto` only from private networks, so the API logs the real client IP
  and `CONSOLE_ALLOWED_IPS` works.

## Files

- `Dockerfile`: targets `api`, `web`, `gateway`, `db`.
- `docker-compose-dev.yml`: builds every image locally. Starts without `MASTER_KEY` (dev key) and with non-secure cookies.
- `docker-compose-prod.yml`: pulls the images from the registry. Requires `POSTGRES_PASSWORD`, `MASTER_KEY` and `WEB_ORIGIN`.
- `docker-compose.yml` is git-ignored, for a machine-local copy of either file.
- `.env.example`: copy to `.env` beside the compose file and fill it in. Variables are described in `DEPLOYMENT.md`.
- `docker/nginx/`: gateway configuration. `docker/api-entrypoint.sh`: applies migrations (`RUN_MIGRATIONS=false` to skip).

## Development

```bash
docker network create publicweb            # once
docker compose -f docker-compose-dev.yml up -d --build
docker compose -f docker-compose-dev.yml logs api | grep -A1 "Setup page"   # one-time Console Admin setup code
# quick check through the gateway
docker run --rm --network publicweb curlimages/curl -s http://samp-bidx-gateway/api/health
```

## Build and publish images

```bash
for s in api web gateway db; do
  docker build --target $s -t registry.sampledge.com/samp-bidx/$s:1.0.0 .
  docker push registry.sampledge.com/samp-bidx/$s:1.0.0
done
# or: docker compose -f docker-compose-dev.yml build && docker compose -f docker-compose-dev.yml push
```

Set `SAMPBIDX_VERSION` in `.env` to roll to another tag.

## Production

```bash
cp .env.example .env    # set POSTGRES_PASSWORD, MASTER_KEY, WEB_ORIGIN=https://your-domain, COOKIE_SECURE=true
docker compose -f docker-compose-prod.yml pull
docker compose -f docker-compose-prod.yml up -d
docker compose -f docker-compose-prod.yml logs api | grep -A1 "Setup page"   # first start only: Console Admin setup code
```

Point the edge proxy on `publicweb` at the gateway container (for example `samp-bidx-gateway-1:80`) and pass
`X-Forwarded-For`, `X-Forwarded-Proto` and `Host`. Data lives in the `db-data` volume; backups in `api-backups`.
Run maintenance commands inside the API container, for example
`docker compose -f docker-compose-prod.yml exec api node dist/cli/reset-owner-password.js`.

To start over with a new Console Admin (removes the current one and reopens `/console/setup` with a new code):

```bash
docker compose -f docker-compose-prod.yml exec api node dist/cli/console-reset.js --yes
```

Without shell access, set `CONSOLE_RESET_TOKEN` in `.env` to any new value and run `docker compose -f docker-compose-prod.yml up -d api`;
the new setup code is in `docker compose -f docker-compose-prod.yml logs api`.

## Versions of Node.js, nginx and PostgreSQL

They are set at the top of the `Dockerfile` as exact versions, so a build never uses an older image from its cache. Raise them when a security release appears: [nginx](https://nginx.org/en/security_advisories.html), [Node.js](https://nodejs.org/en/blog/vulnerability), [PostgreSQL](https://www.postgresql.org/support/security/). Stay on PostgreSQL 16: another main version cannot read the saved data without a migration.

After a database that ran on a version before 16.16 starts with 16.16 for the first time, rebuild two indexes once. Older versions could damage indexes of this kind. No data is changed:

```sql
REINDEX INDEX CONCURRENTLY "EmailLog_starred_idx";
REINDEX INDEX CONCURRENTLY "OnboardingSubmission_dupKeys_idx";
```
