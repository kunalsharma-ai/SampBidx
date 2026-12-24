# Performance and scalability

## Load test (16 December 2026)

**Set-up:** one 4-core, 15 GB machine running PostgreSQL 16, the API and the load generator together. One organisation with **3,005 bids** (with countries and history), signed in as a Super Workspace administrator, so every request sees all 3,005 bids. 50 clients send requests back to back for 12 seconds per endpoint. Tools: `apps/api/scripts/bulk-bids.cjs` (adds test bids) and `apps/api/scripts/loadtest.mjs`.

### One API instance, 50 clients at once

| Endpoint | Req/s | p50 ms | p95 ms | p99 ms | Errors |
|---|---|---|---|---|---|
| GET /auth/me | 684 | 72 | 96 | 115 | 0 |
| GET /dashboard (all 3,005 bids) | 17 | 3,580 | 3,659 | 3,695 | 0 |
| GET /bids (latest 500) | 82 | 626 | 768 | 901 | 0 |
| GET /bids/:id | 453 | 111 | 135 | 148 | 0 |
| GET /rfqs | 429 | 117 | 146 | 162 | 0 |
| GET /notifications | 623 | 79 | 101 | 112 | 0 |
| GET /fx/rates | 680 | 73 | 92 | 101 | 0 |
| POST /reports/run (500 rows) | 8 | 8,125 | 8,755 | 8,960 | 0 |

With one person at a time the dashboard answers in about 150 ms, the bid list in about 40 ms and a 500-row report in about 300 ms. The long times above are queueing: 50 people pressing refresh on the heaviest pages at the same instant.

### Fixes made from this test

| Problem found | Fix | Effect |
|---|---|---|
| Bid list loaded the full pricing documents of 500 bids | Load only the listed columns | 106 ms → 38 ms per request; 17 → 82 req/s under load |
| Dashboard loaded every bid's pricing document to add up profit | Profit summed inside PostgreSQL | 303 ms → 188 ms |
| Dashboard's recent-activity query listed 3,000 ids | Filter by the same scope instead, plus an index on history time | 188 ms → 146 ms |

### Several API instances

The API can now run as several instances behind a load balancer:

- `REALTIME_BUS=postgres` on every instance shares live notifications and chat events through PostgreSQL LISTEN/NOTIFY (tested).
- `BACKGROUND_JOBS=false` on every instance except one, so reminders, polling, schedules and backups run once.
- Sessions are stored in the database, so any instance can serve any request.

On this single 4-core test machine three instances gave only about 20% more throughput on the heavy pages, because PostgreSQL, the three API processes and the load generator were sharing the same 4 cores. On separate machines each instance adds its own CPU.

## Known limits and next steps

- The dashboard and reports work on all bids in scope in the API process. They stay fast to a few thousand bids per organisation. For tens of thousands, move the dashboard totals into SQL aggregates or a nightly summary table.
- Reports return at most 500 rows on screen; exports run as background jobs.
- Files are stored in the database (8 MB each). For heavy document use, move them to object storage.
- Not tested: a full browser-level test with many users, or a separate database server.

## Bid workspaces with 20,000 RFQs (23 December 2026)

One desk with 20,031 RFQs on a small test machine, one user at a time, median of seven requests through the web server.

| Request | Bid Manager | Bid Executive |
| --- | --- | --- |
| RFQ list, first page | 49 ms | 42 ms |
| RFQ list, text search | 124 ms | 98 ms |
| Dashboard | 304 ms | 85 ms |
| Analytics, this quarter | 202 ms | 121 ms |
| Workload | 192 ms | not available |

Lists are paged and filtered in the database, which has indexes for stage, owner, received date and deadline.
