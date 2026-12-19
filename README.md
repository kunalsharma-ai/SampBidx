# SampBidX

Bid, RFQ and quotation management for market research and sample businesses, with a four-level workspace model:

1. **Console Admin**: the platform operator. There is no built-in Console email; the Console Admin signs in with the email they chose at first-run setup.
2. **Super Workspace**: one per paying client (tenant).
3. **Bid Manager workspaces**, created by the Super Workspace within its limits.
4. **Bid Executive workspaces**, which can report to a Bid Manager workspace.

The Console decides which features and capacity each client gets. A Super Workspace can only pass those features on, and a lower level can never get more than the level above it. The API enforces this on every request, not only the menus. See [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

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

More documentation: [Feature matrix](docs/FEATURE_MATRIX.md) · [Permissions](docs/PERMISSIONS.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Testing report](docs/TESTING.md)
