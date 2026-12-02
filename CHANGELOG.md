# Changelog

Tixbook follows [Semantic Versioning](https://semver.org/). Numbers in brackets are
decisions in [DECISIONS.md](./DECISIONS.md).

## [1.0.0] - 2026-12-02

First complete version, built in phases 1–9 of [PLAN.md](./PLAN.md).

### Phase 1: Foundations
- Next.js frontend on Vercel, Express API on Render, PostgreSQL on Neon with Prisma (001,
  013, 018).
- Event list and event pages as Server Components; a 10-second timeout and a Retry screen
  for the sleeping free API (015, 017).
- Separate dev and production databases, and a seed that refuses to run on production
  (019, 020).

### Phase 2: Auth and security
- Sign-up and login with database sessions in httpOnly cookies and Argon2id passwords
  (023, 024).
- Organiser and attendee roles; Google login with OAuth 2.0 and PKCE (025, 027, 028).
- First-party cookies through Vercel's `/api` rewrite, and a CSRF check on every write (029).

### Phase 3: Find events
- Search, filters and cursor pagination; "My events" with editing (030, 032).
- Reusable UI components, toasts, an accessibility pass, first Playwright tests (031).

### Phase 4: Booking and concurrency
- 5-minute seat holds with a row lock, so seats are never oversold (008, 034, 035).
- Idempotency keys, so a retry is one booking; locking measured against optimistic (010, 038).
- Booking page with a countdown, and "My tickets" (039, 040).

### Phase 5: Payments
- Stripe Checkout in test mode, confirmed only by a signed webhook; duplicate webhooks
  handled; late payments confirmed or refunded (041–045).
- Tickets as signed JWT QR codes, checked against the database (046, 047).
- Organiser dashboard (048).

### Phase 6: Background jobs and email
- Confirmation and reminder emails through a pg-boss queue in Postgres, saved in the
  booking's transaction (049–052).
- Retries with backoff, a dead letter queue and a circuit breaker (051, 053).

### Door check-in (between phases 6 and 7)
- Organiser scanner page with the phone camera; one conditional update, so a ticket is let
  in only once (055–059).

### Phase 7: Performance
- Event cache in Upstash Redis, never caching seats left (060–063, 072).
- Rate limits per user and per IP, with a growing login wait instead of a lockout
  (064–068).
- Indexes checked with `EXPLAIN ANALYZE`, a sized Prisma pool, Core Web Vitals measured
  (070, 071).

### Phase 8: Shipping and running
- GitHub Actions CI as the merge gate: lint, type-check, tests, API Docker image, e2e
  (075–077); `main` protected by a ruleset (082).
- Graceful shutdown on SIGTERM; rollback by redeploying, with forward-only migrations
  (079, 080).
- Structured JSON logs with request ids (083, 084).
- Sentry for API errors with privacy settings, and alerts for new errors, dead-lettered
  emails and missed reminders (085–090).

### Phase 9: Write-up
- README for recruiters: architecture diagram, key decisions, what broke, how I'd scale it.
- This changelog, and the remaining plan items marked done or dropped.

### Not in 1.0.0
See "Known limitations and next steps" in the [README](./README.md#known-limitations-and-next-steps).
