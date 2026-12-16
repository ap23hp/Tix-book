# Tixbook

An event and ticket booking app: organisers publish events, attendees book and pay for
seats, and the same seat is never sold twice.

**Live:** https://tix-book.vercel.app · **API:** https://tixbook-api.onrender.com/api/v1/events

> ⏳ **The first load can take about a minute.** The API runs on Render's free plan, which
> sleeps after 15 minutes without traffic. If you see *"Couldn't load events"*, wait a few
> seconds and press **Retry**.

**Demo video:** (coming soon)

**Stack:** TypeScript · Next.js 16 (App Router, React 19) · Express 5 · PostgreSQL (Neon) +
Prisma · Redis (Upstash) · pg-boss job queue · Stripe (test mode) · Resend · Sentry ·
Jest, React Testing Library, Playwright · GitHub Actions · Docker (API image, CI only)

Payments use Stripe's **test mode**: pay with `4242 4242 4242 4242`, any future date, any CVC.

## The problem

100 people try to book the last 5 seats of an event at the same moment. Each request reads
"5 seats left" before any of them has saved anything, so without protection all of them
succeed and the event is oversold. Tixbook is built so that:

- **exactly 5 get seats**, and everyone else is told it's sold out;
- **nobody is charged twice**: a double click, a retry or the same Stripe webhook arriving
  twice counts once;
- **unpaid holds are released**: seats are held for 5 minutes while you pay, then go back on
  sale; a payment that arrives too late is confirmed if seats are still free, otherwise
  refunded.

Tested: 20 simultaneous requests for 5 seats give exactly 5 bookings; with the row lock
removed, the same kind of test sold 10 seats for 5 places.

## Architecture

```mermaid
flowchart TB
    B["Browser"] -->|"pages, /api/* rewrite"| V["Vercel: Next.js 16"]
    V -->|"server-side fetch, /api/*"| R["Render: Express 5 API"]
    B -->|"pays on Stripe's page"| S["Stripe Checkout"]
    S -->|"signed webhook"| R
    R --> N[("Neon PostgreSQL<br/>data + pg-boss jobs")]
    R --> U[("Upstash Redis<br/>cache, rate limits")]
    R -->|"email jobs, worker in the API"| E["Resend"]
    R -->|"errors, alerts"| Y["Sentry"]
    G["GitHub Actions CI"] -->|"must pass to merge"| M["main branch"]
    M -.->|"auto deploy"| V
    M -.->|"auto deploy"| R
```

The browser only talks to the Vercel site; `/api/*` is rewritten to the API on Render, so
the session cookie is first-party and no CORS is needed. The API enforces every rule, because
the client can always be bypassed. Only Stripe's signed webhook confirms a payment. Email
jobs live in the same Postgres (pg-boss) and are sent by a worker inside the API process.

## Key decisions

Every decision has its options, trade-off and "what changes at scale" in
[DECISIONS.md](./DECISIONS.md).

| Area | What I chose | Decisions |
|---|---|---|
| No overselling | Lock the event row (`SELECT … FOR UPDATE`), count and insert in one transaction; measured against optimistic locking | 034, 038 |
| Seat holds | 5-minute holds with a stored end time, expired lazily (no cron) | 008, 035 |
| Payments | Confirmed only by Stripe's signed webhook; duplicates handled by event id **and** payment id; late payments confirmed or refunded | 041, 042 |
| Idempotency | A key from the browser + a unique constraint: retries are one booking | 010 |
| Tickets | QR code = signed JWT, also checked against the database at the door (a JWT can't be revoked) | 046 |
| Emails | The job is saved **in the same transaction** that confirms the booking | 050, 051 |
| Failed emails | Dead letter queue, one Sentry alert per given-up job, jobs kept 30 days for `redrive()` | 051, 089 |
| Caching | Event rows cached in Redis; **seats left never cached**; `no-store` on every API answer | 063, 072 |
| Rate limits | Seat holds and ticket checks per user; login and sign-up per IP; growing wait per account, no lockout | 064, 065, 068 |
| Auth | Database sessions (not JWT), only a hash of the token stored; Argon2id passwords; Google OAuth with PKCE | 023, 024, 027 |
| CI | Lint, type-check, tests, Docker image and e2e must pass; `main` protected by a ruleset | 076, 077, 082 |
| Logs | pino JSON lines, our own request id on every line and in 500 answers | 083, 084 |
| Error monitoring | Sentry, errors only; nothing personal collected, every event scrubbed again | 086, 087 |

## What broke and how I fixed it

Real problems, with the evidence in [QUALITY_NOTES.md](./QUALITY_NOTES.md):

- **Graceful shutdown never ran in production.** Render started the API with `npm start`;
  on a restart the old instance logged no shutdown line at all. With `node` directly, the
  old instance logged every shutdown step in about 20 ms. CI's Docker check couldn't catch
  it: the image already started `node`, and Render's start command lives in Render's
  settings, not the repo (decision 085).
- **A phone test failed only in CI, and on iPhones.** The scan result appeared below the
  fold on an 844 px screen. Locally, Chromium's scroll anchoring scrolled it back into view;
  Safari has no scroll anchoring. Reproduced with `overflow-anchor: none`, fixed by
  reserving the result's space, and the test now runs with scroll anchoring off
  (decision 059).
- **Dev tools inside the production Docker image.** The CI check failed: TypeScript was in
  the image. `@prisma/client`'s optional peer dependencies are kept by `--omit=dev`; adding
  `--omit=optional` took `node_modules` from 384 MB to 124 MB (decision 077).
- **A locking test that passed locally and failed in CI.** It hoped requests would collide.
  Against Neon (~20 ms a query) they always did; against CI's local Postgres (~0.1 ms) they
  didn't. A barrier in the test now makes 5 transactions read before any writes: 50/50
  local runs, and CI passed.
- **"A worker process has failed to exit gracefully" in every CI run.** A safety timer in
  the deadlock test was never cleared. Reproduced locally only by making that file one of
  the last to run; fixed by clearing it, and the warning came back 3/3 when I removed the
  fix on purpose.
- **Sentry's new default would have collected personal data.** v11 removed
  `sendDefaultPii`; its replacement collects everything when it isn't set. Every option is
  now off, and `beforeSend` scrubs each event again. A test sends an event with a cookie,
  a password and an email in it, and checks none of them leaves (decision 087).

## Testing

| Where | Tests | What they cover |
|---|---|---|
| `api/` | 270 (Jest + Supertest, 27 suites) | Routes, concurrency (oversell, idempotency, deadlock), payments and webhooks, jobs and retries, rate limits, logging, error monitoring, graceful shutdown. Real Postgres; Stripe and Resend replaced. |
| `web/` | 189 (Jest + React Testing Library, 30 suites) | Components, forms, pages |
| `web/` | 20 end-to-end (Playwright, 5 files) | Browse, the full booking and payment flow, door scanning on desktop and phone, and 14 accessibility tests with axe (WCAG 2.2 A + AA). The real-Stripe test is skipped in CI. |

Counts from runs on 2 Dec 2026 (API: 3 Dec). Important tests were checked by breaking the code on
purpose and watching them fail (recorded in QUALITY_NOTES). CI runs all of it on every pull
request, against a throwaway Postgres.

## How I'd scale this (not built)

What I would change with real traffic, and why. None of this is in the code.

- **Read replicas** for the event list and pages; bookings and the seat count stay on the
  primary, where the row lock lives.
- **Connection pooling** in front of Postgres (Neon's pooled endpoint or PgBouncer), so many
  API instances don't run out of connections (today: one instance, a pool of 5, decision 070).
- **A separate worker process** for email jobs, so a backlog can't slow down bookings, and
  each can be scaled and deployed on its own.
- **CDN caching of event details**, with seats left from a separate uncached endpoint
  (decisions 063, 072).
- **Horizontal scaling** of the API behind a load balancer, with Redis healthy: the
  in-memory rate-limit fallback counts per instance.
- **Sentry tracing** with a sample rate, to see slow requests, not only errors.
- **SLOs**, for example on booking success rate and latency, with alerts on the error
  budget instead of on single events.

## Rollback

- **Code:** redeploy the previous commit in Render (Deploys → Rollback), or revert on `main`.
- **Data:** migrations are forward-only and backwards-compatible ("expand, then contract"),
  so older code still runs on the newer schema and the schema is never rolled back. A wrong
  migration is fixed by a new one (decision 079).

## Known limitations and next steps

- **Free hosting sleeps.** The API stops after 15 minutes idle; reminder emails due while
  it sleeps go out late or are missed, and both are logged (decision 069).
- **No deploy gate.** Render deploys `main` without waiting for CI on `main`; PRs must pass
  CI first (decision 081).
- **No waitlist.** An event shows "Sold out" while its last seats are on a 5-minute hold; if
  they come back unpaid, nobody is told (decision 091).
- **Sentry for the web app** is not set up (API only).
- **No feature flag**, no session with real users yet, and **no k6 load test** (the
  concurrency numbers come from tests and a locking lab, not a load test).
- **Open issues:** possible duplicate API calls on page load
  ([#104](https://github.com/ap23hp/Tix-book/issues/104)); where to run `redrive()` for
  dead-lettered emails in production ([#106](https://github.com/ap23hp/Tix-book/issues/106)).
- **`npm audit` (2 Dec 2026):** API 30 findings (1 critical, 3 high, 26 moderate), web 25
  (1 critical, 24 moderate). In production dependencies only: API 4 (1 critical
  `cross-spawn`, 3 high through the Prisma CLI's `effect`), web 0. npm's suggested fix is a
  major downgrade of Prisma, so not applied; never `--force`.
- **GitHub security alerts:** All 8 CodeQL alerts triaged: 2 fixed (#110), 6 dismissed
  with a reason each (5 false positives, 1 won't fix: the Stripe webhook). After the fix,
  CodeQL re-raised the Google callback alert on the moved line (#10); dismissed as a false
  positive because CodeQL doesn't recognise our own rate limiter. See QUALITY_NOTES.
  Dependabot alerts are off for this repository.

## Run it locally

You need Node.js 22 and a development PostgreSQL database (for example a free Neon branch).
Never point a local `.env` at production.

```bash
# API, port 4000
cd api && npm install
# api/.env from api/.env.example: DATABASE_URL, SEED_ALLOWED_HOST, TICKET_JWT_SECRET,
# optional STRIPE_*, GOOGLE_*, RESEND_API_KEY, EMAIL_*, UPSTASH_*, LOG_LEVEL, SENTRY_*
npx prisma migrate dev --config prisma7.config.ts
npx prisma db seed --config prisma7.config.ts   # deletes all data first (dev only)
npm run dev

# Web, port 3000 (second terminal)
cd web && npm install
# web/.env.local from web/.env.example: API_URL
npm run dev
```

Tests: `npm test` in `api/` and `web/`; `npm run test:e2e` in `web/` (run
`npx playwright install chromium` once). Each `.env.example` explains every variable.

## Screenshots

| | |
|---|---|
| ![Upcoming events, grouped by month, with search and filters](docs/screenshots/home.png) | ![An event page with the date, venue, seats left and a Book tickets button](docs/screenshots/event.png) |
| **Find events:** search, filters and cursor pagination | **Event page:** seats left from the same calculation as the list |
| ![A held booking with a 4:56 countdown and a Confirm booking button](docs/screenshots/booking.png) | ![My tickets with a held and a confirmed booking](docs/screenshots/my-tickets.png) |
| **Booking:** seats held for 5 minutes, countdown from the server's clock | **My tickets:** every booking with its status and reference |

Screenshots use throwaway test data.

## Project docs

- [CHANGELOG.md](./CHANGELOG.md): what each phase delivered
- [DECISIONS.md](./DECISIONS.md): 90 decisions with options and trade-offs
- [QUALITY_NOTES.md](./QUALITY_NOTES.md): test evidence, incidents and open questions
- [LEARNING_LOG.md](./LEARNING_LOG.md): what I learned at each step, mistakes included
- [AI_USAGE.md](./AI_USAGE.md): how I used AI on this project
- [docs/](./docs): database schema, wireframes, query plans, screenshots

---

Built by Apra Khanna.
