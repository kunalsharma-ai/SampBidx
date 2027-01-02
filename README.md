# SampBidX

Bid and quotation management for market research and sample businesses. One role hierarchy for every organisation:

1. **Console Admin**: runs the platform. Creates client organisations with their primary Super Admin and sets the subscription, the total number of users and the available capabilities. Nothing else about a client's people.
2. **Super Admin**: runs one organisation: its people, teams, permissions and settings.
3. **Admin**: looks after the people and teams given to them, within the access a Super Admin allows.
4. **Member**: works on assigned bids and tasks.

A 100-user plan means 100 users in total, in whatever mix of roles the client chooses. The API enforces every rule on each request, not only the menus. See [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

## Stack

| Part | Technology |
| --- | --- |
| `packages/core` | Pure TypeScript engines: pricing (decimal.js), sample allocation, multi-country specifications, RFQ extraction, the feature-inheritance permission engine, lifecycle rules |
| `apps/api` | NestJS 11, Prisma 6, PostgreSQL 16, argon2 password hashing, TOTP two-step sign-in |
| `apps/web` | Next.js 16, React 19, Tailwind 4, motion. Charts are lightweight SVG and CSS |

## Run locally

```bash
pnpm install
cp apps/api/.env.example apps/api/.env      # set DATABASE_URL and MASTER_KEY
pnpm db:migrate
pnpm --filter @sampbidx/core build
pnpm dev:api                                 # http://localhost:4000
pnpm dev:web                                 # http://localhost:3000
```

On first start, while no Console Admin exists, the API prints a **one-time setup code** in its log (only a hash is stored). Open `/console/setup`, enter the code with **your own email**, full name and password. You are signed straight in, and from then on you sign in with that email at `/console/login`. The setup page stays closed while a Console Admin exists. Two-step verification is optional: turn it on in **Console Settings** or **My Security**. To print a new setup code before setup is done, restart the API or run `pnpm --filter @sampbidx/api console:setup-code`. No email or password is hard-coded anywhere. To start over with a new Console Admin, run `pnpm --filter @sampbidx/api console:reset` on the server (see [Fresh start](docs/DEPLOYMENT.md#fresh-start-new-console-admin)). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Tests

```bash
pnpm --filter @sampbidx/core test   # 34 engine tests
pnpm --filter @sampbidx/api test    # 30 end-to-end API tests; needs PostgreSQL and a database whose name ends in _test
```

More documentation: [Feature matrix](docs/FEATURE_MATRIX.md) · [Public website](docs/WEBSITE.md) · [Permissions](docs/PERMISSIONS.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Master Samp Console](docs/MASTER-CONSOLE.md) · [Testing report](docs/TESTING.md)
