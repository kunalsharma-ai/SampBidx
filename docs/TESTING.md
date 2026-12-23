# Testing report

| Suite | Command | Result |
| --- | --- | --- |
| Core engines (pricing, allocation, multi-country, extraction, formulas, permissions) | `pnpm --filter @sampbidx/core test` | 115 passed |
| API end to end, against a real PostgreSQL `_test` database | `pnpm --filter @sampbidx/api test` | 255 passed |
| Type checks for API and web | `pnpm typecheck` | Clean |
| Web production build | `pnpm --filter @sampbidx/web build` | Clean |

The API tests cover:

- **Sign-in and accounts:** console-only sign-in, CSRF, forced password change, lockout and two-step sign-in.
- **Console:** feature create, rename and delete; plans; client creation with credentials.
- **Limits and inheritance:** capacity limits, grant validation, a Console disable cascading down, and a Super lock.
- **Access control:** executives blocked from management APIs, Console accounts blocked from client data, and tenant isolation.
- **Bid work:** RFQ extraction and assignment; multi-country apply, lock and undo; cost redaction; approvals, cancelling an approval and self-approval.
- **Platform rules:** level dashboards, signing users out on suspend, and an immutable audit log.
- **Bid workspaces** (`bid-workspaces.e2e.test.ts`, 40 tests): intake, duplicates and import; assignment, sharing and isolation; the editing lock and takeover; the whole way from RFQ to won and lost; approval limits and escalation; follow-ups and files; dashboard numbers against the lists behind them; permissions changed while people work.

## Manual run

The full stack was run in a browser. One script used the real API to create plans and clients, then worked through:

- creating workspaces and people;
- RFQ extraction and assignment;
- bids with country splits and pricing;
- submission, approval, and moving bids to won and lost.

Screenshots were taken of all four workspace levels with no browser console errors.

### Bid workspaces (23 December 2026)

A Bid Manager and a Bid Executive were signed in side by side in a browser: pasted e-mail, assignment, reserved editing and takeover, requirement review, vendor price, clarification, bid, cost sheet, approval, submission, follow-up, won, import, bulk assignment, workload, dashboard figure to list, lost connection, and manager pages refused to the executive. Every menu link in the three workspaces was opened by clicking. The main screens were also checked in dark mode and at phone width.

## Onboarding Hub

`apps/api/test/onboarding-hub.e2e.test.ts` (37 tests) covers signatures and replay, repeats and changed copies, side and organisation isolation, encryption, masking, file checks, retries, mapping, pull refusals, import, workflow, merge and adding to the directory. A browser run then went from the Console's approval to the client appearing in the list, for the Super Workspace, a Bid Manager and a Bid Executive, on a phone size and in Arabic, with no console errors.

Not tested, because it needs systems outside this repository:

- A delivery from the live onboarding portal. The tests use signed samples in the format the build brief describes.
- The scheduled pull against a real form server.
- The largest uploads through the production reverse proxy. The nginx change has not run on a server.
- Viruses in documents: there is no scanner.
