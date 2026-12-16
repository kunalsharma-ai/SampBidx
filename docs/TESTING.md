# Testing report

| Suite | Command | Result |
| --- | --- | --- |
| Core engines (pricing, allocation, multi-country, extraction, formulas, permissions) | `pnpm --filter @sampbidx/core test` | 34 passed |
| API end to end, against a real PostgreSQL `_test` database | `pnpm --filter @sampbidx/api test` | 30 passed |
| Type checks for API and web | `pnpm typecheck` | Clean |
| Web production build | `pnpm --filter @sampbidx/web build` | Clean |

The API tests cover:

- **Sign-in and accounts:** console-only sign-in, CSRF, forced password change, lockout and two-step sign-in.
- **Console:** feature create, rename and delete; plans; client creation with credentials.
- **Limits and inheritance:** capacity limits, grant validation, a Console disable cascading down, and a Super lock.
- **Access control:** executives blocked from management APIs, Console accounts blocked from client data, and tenant isolation.
- **Bid work:** RFQ extraction and assignment; multi-country apply, lock and undo; cost redaction; approvals, cancelling an approval and self-approval.
- **Platform rules:** level dashboards, signing users out on suspend, and an immutable audit log.

## Manual run

The full stack was run in a browser. One script used the real API to create plans and clients, then worked through:

- creating workspaces and people;
- RFQ extraction and assignment;
- bids with country splits and pricing;
- submission, approval, and moving bids to won and lost.

Screenshots were taken of all four workspace levels with no browser console errors.
