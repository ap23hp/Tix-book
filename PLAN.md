# Ticket Booking App — Plan

An event and ticket booking app. Organisers publish events, attendees hold a seat, pay, and get a ticket. The system never sells the same seat twice.

**The hard problem:** when 100 people try to book the last 5 seats at the same moment, exactly 5 get them, nobody is charged twice, and unpaid holds are released.

---

## 1. Why I'm building this

- "Design a ticket booking system" is a common system design interview question, so this doubles as interview prep.

---

## 2. Users and core flows

**Organisers** create events: title, date, venue or online link, ticket price, seat limit.
**Attendees** browse events, hold a seat, pay, get a confirmation email and ticket.

1. Browse and search upcoming events
2. Sign up / log in as organiser or attendee
3. Book: seat held for 5 minutes, confirmed on payment or released
4. Pay through Stripe (test mode)
5. Confirmation email, then a reminder before the event
6. "My tickets" (attendee) / "My events and bookings" (organiser)

---

## 3. Stack

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript everywhere | |
| Frontend | Next.js + React | Main focus |
| Styling | Tailwind, CSS Modules, or a component library |
| Wireframes |
| API | Node.js + Express (separate service) |
| Database | PostgreSQL  |
| Cache / rate limiting | Redis | |
| Background jobs | pg-boss or a Redis queue |  |
| Payments | Stripe test mode | |
| Email | Transactional email service with free tier 
| Unit / component tests | Vitest or Jest + React Testing Library | 
| API tests | Supertest (or similar) | |
| End-to-end tests | Playwright | |
| Accessibility checks | Lighthouse, axe DevTools, eslint-plugin-jsx-a11y | |
| Load testing | k6 | |
| Fake data | @faker-js/faker | |
| Containers, CI/CD | Docker, GitHub Actions | |


### Tickets
- Tracked in **GitHub Issues** with a **GitHub Project board** (Backlog → In progress → Done).
- One branch per ticket, one pull request per ticket, ticket number in the PR title.
- Labels: `frontend`, `api`, `database`, `auth`, `a11y`, `test`, `infra`, `concept`.


### Definition of Done (every ticket)
- [ ] Works locally and on the deployed app
- [ ] At least one test (API, component, or both)
- [ ] Accessibility check: semantic HTML, labels, keyboard navigation, no Lighthouse a11y errors (UI tickets)
- [ ] Loading, empty and error states handled (UI tickets)
- [ ] Responsive: checked at mobile and desktop widths (UI tickets)
- [ ] Matches the wireframe, or the wireframe is updated (UI tickets)
- [ ] No TypeScript errors, ESLint passes
- [ ] Explain test done and noted in LEARNING_LOG.md
- [ ] DECISIONS.md updated if I made a choice



### Phase 1 — Foundations
**Goal:** a deployed app that lists events and lets someone create one.

Tasks
- [x] ~~One-page spec: users, pages, event and booking data~~ dropped (decided early on: no separate spec; the Issues and DECISIONS.md cover it)
- [x] Wireframes for every page (mobile and desktop), including the booking flow
- [x] Database schema: users, events, bookings
- [x] Choose styling approach (Tailwind, CSS Modules, or a component library), log why
- [x] Basic design tokens: colours (checked for contrast), spacing, font sizes
- [x] App layout: header, navigation, footer, main content area
- [x] Mobile-first responsive base layout
- [x] Repo setup: Next.js frontend, Express API, TypeScript, ESLint, Prettier
- [x] Pick ORM (Prisma or Drizzle) and test runner (Vitest or Jest), log both in DECISIONS.md
- [x] Neon database and first migration
- [x] Seed script with faker
- [x] API: list events, get one event, create event (no auth yet)
- [x] Pages: event list, event detail, create-event form
- [x] Decide which pages are Server Components and which are Client Components, log why
- [x] Typed `fetchJson<T>()` helper (generics)
- [x] First API test and first component test
- [x] Add eslint-plugin-jsx-a11y; Lighthouse dropped: moved to phase 7 (022), where Core Web Vitals were measured with a script and accessibility with axe
- [x] Deploy: frontend to Vercel, API to Render, settings in environment variables
- [x] GitHub Project board set up with phase 1 tickets (GitHub Projects under my profile, outside the repo)

Concepts: REST design, status codes, schema design, relationships, migrations, seeding, environment variables, Server vs Client Components, generics, async/await, wireframing, mobile-first responsive design
Accessibility: semantic HTML, form labels, heading order, landmarks (header, nav, main)
Explain test: REST, status codes, migrations, environment variables, Server Components

---

### Phase 2 — Auth and security (weeks 3–4)
**Goal:** organisers and attendees can sign up and log in; only organisers can create events.

Tasks
- [x] Sign up and log in with email and password (hashed passwords)
- [x] Choose sessions or JWT, log the trade-off
- [x] Roles and permissions: organiser vs attendee
- [x] Google login (OAuth)
- [x] Protect API routes with middleware
- [x] Login and sign-up pages (wireframe first)
- [x] Header shows login state; menus change by role (organiser vs attendee)
- [x] Protected pages redirect to login
- [x] CORS set up correctly between Vercel and Render
- [x] CSRF protection (if using cookies)
- [x] Input validation on every endpoint
- [x] Secrets in environment variables only, never in the repo
- [x] Tests: login success/failure, protected route returns 401/403

Concepts: sessions vs JWT, password hashing, roles and permissions, OAuth, CORS, CSRF, XSS, SQL injection, secrets management, TLS/HTTPS, closures (middleware)
Accessibility: accessible form errors, focus moves to the first error
Explain test: sessions vs JWT, CORS, CSRF vs XSS, why hash passwords

---

### Phase 3 — Solid frontend and API (weeks 5–7)
**Goal:** a polished, reliable app good enough to show employers.

Tasks
- [x] Search and filter events
- [x] Pagination on the event list (API and UI)
- [x] API versioning (`/api/v1/...`)
- [x] Consistent error format and error handling in the API
- [x] Loading, empty and error states on every page
- [x] Forms with client and server validation
- [x] Handle race conditions in data fetching (e.g. fast typing in search)
- [x] Effect cleanup to avoid memory leaks
- [x] Use a database transaction where two writes must succeed together
- [x] State management decision (local state vs context vs a library), log why
- [x] "My events" page ("My tickets" moved to phase 4, decision 033)
- [x] Reusable components: Button, Input, Select, Card, Modal, Badge, Spinner
- [x] Toast / notification messages for success and errors
- [x] Event cards and event detail page polished (date, price, seats left; no event images in 1.0.0)
- [x] Responsive pass on every page (mobile, tablet, desktop)
- [x] Full keyboard navigation pass and axe DevTools pass
- [x] First Playwright end-to-end test: browse → open event
- [x] README first version, live link

Concepts: rendering in React and Next.js, state management, hooks pitfalls (stale closures, dependency arrays), race conditions in fetching, memory leaks, pagination, API versioning, error handling, transactions, component design (props, composition, reuse)
Accessibility: keyboard navigation, visible focus, colour contrast, skip link, modal focus trap and Escape to close, toasts announced to screen readers
Explain test: how React re-renders, useEffect cleanup, pagination types, transactions

---

### Phase 4 — Booking and concurrency (weeks 8–9)
**Goal:** the hard problem. No double bookings, holds that expire.

Tasks
- [x] Hold a seat for 5 minutes (booking status: held → confirmed / expired)
- [x] Prevent double booking: try optimistic locking, then pessimistic locking (`SELECT ... FOR UPDATE`), log the trade-off
- [x] Idempotency: the same booking request sent twice creates one booking
- [x] Release expired holds: lazy expiry instead of a cron job (Render sleeps; decision 035)
- [x] Countdown timer on the frontend (watch for stale closures and cleanup)
- [x] Booking flow UI: "Book" button → seat held screen → clear message when the hold expires
- [x] Clear "sold out" and "someone else got the last seat" states
- [x] "My tickets" page: the attendee's bookings, with status (moved from phase 3, decision 033)
- [x] Deliberately cause and observe a deadlock, then explain how to avoid it
- [x] Test: many parallel booking requests for the last seats → exactly the right number succeed

Concepts: race conditions, optimistic vs pessimistic locking, idempotency, seat holds with expiry, cron jobs, deadlocks, event loop (timers)
Accessibility: countdown announced politely to screen readers (`aria-live`), not every second
Explain test: optimistic vs pessimistic locking, idempotency, deadlocks

---

### Phase 5 — Payments (weeks 10–11)
**Goal:** pay with Stripe test cards; a booking is confirmed only after payment.

Tasks
- [x] Stripe Checkout in test mode
- [x] Webhook endpoint that confirms the booking; verify the webhook signature
- [x] Handle duplicate webhook deliveries (idempotency again)
- [x] Handle payment failure and abandoned checkout (hold expires); late payments are refunded (decision 041)
- [x] Timeouts on calls to Stripe
- [x] Payment success and payment failed pages (states of the booking page, decision 044)
- [x] Ticket page: event details, booking reference, QR code (signed JWT, decision 046)
- [x] Organiser dashboard: bookings per event, seats left, held vs confirmed
- [x] Tests: webhook confirms booking; duplicate webhook does nothing twice

Concepts: Stripe Checkout, webhooks, retries, payment failure handling, timeouts
Accessibility: clear payment status messages, not colour-only
Explain test: webhooks, why never trust the redirect page alone, idempotency keys

---

### Phase 6 — Background work and email (weeks 12–13)
**Goal:** confirmation and reminder emails sent reliably.

Tasks
- [x] Choose queue: Postgres-based (pg-boss) or Redis, log why (watch Upstash command limits)
- [x] Confirmation email via the queue
- [x] Reminder email before the event (a delayed job, plus a GitHub Actions schedule that wakes Render, decision 052)
- [x] Retries with exponential backoff
- [x] Dead letter queue for jobs that keep failing
- [x] Timeouts and a simple circuit breaker around the email provider
- [x] Tests: failed job is retried, then goes to the dead letter queue

Concepts: message queues, retries, exponential backoff, dead letter queues, timeouts, circuit breakers, cron jobs, event loop
Explain test: why use a queue, backoff, dead letter queue, circuit breaker

---

### Phase 7 — Performance (weeks 14–15)
**Goal:** fast pages and a fast API, with numbers to prove it.

Tasks
- [x] Find and fix an N+1 query
- [x] Add database indexes; compare query plans before and after (`EXPLAIN ANALYZE`)
- [x] Connection pooling for Postgres
- [x] Cache the event list in Redis; invalidate when an event changes
- [x] Rate limiting on login and booking endpoints
- [x] CDN and image optimisation for the frontend: checked, nothing to cache at the CDN (seats left) or to optimise (no raster images) (072)
- [x] Measure Core Web Vitals (LCP, INP, CLS) before and after, record numbers
- [x] ~~Optional: live "seats left" counter with SSE or WebSockets~~ dropped: not built, written up instead (073)

Concepts: indexing, N+1 queries, query optimisation, connection pooling, caching, cache invalidation, CDN, rate limiting, latency, Core Web Vitals
Accessibility: live seat counter announced sensibly
Explain test: indexes, N+1, cache invalidation, LCP/INP/CLS

---

### Phase 8 — Shipping and running (weeks 16–17)
**Goal:** run it like a production system.

Tasks
- [x] API image built and tested in CI (decision 077; no web image, no docker compose)
- [x] GitHub Actions: lint, type-check, tests on every push; CI is the merge gate (076)
- [x] Deploy only when tests pass: decided against for now, no deploy gate (decision 081)
- [x] Health check endpoint
- [x] Structured logging: pino, request IDs (#101, decisions 083–084)
- [x] Sentry for API errors, with alerts (#102, decisions 085–090)
- [x] ~~Sentry for the web app~~ dropped → Known limitations (README)
- [x] Uptime: no uptime checker (decision 078)
  - If one is ever added, it must point at a **Vercel-only URL** (a page that never calls the API),
    never the API's `/health`: a check every 5 minutes would keep Render awake 24/7 (~720 of
    the workspace's 750 free hours) and Neon awake 24/7 (~180 CU-hours, over the free 100,
    which suspends the database). Decision 069.
- [x] ~~Feature flag for one feature~~ dropped → Known limitations (README)
- [x] ~~Practise a rollback~~ dropped: not practised; rollback steps written down (079, README "Rollback")
- [x] Semantic versioning and a CHANGELOG (CHANGELOG.md, tag v1.0.0)
- [x] Playwright tests in CI: full booking flow

Concepts: Docker, CI/CD, automated tests, semantic versioning, feature flags, rollbacks, health checks, logging, monitoring, alerts
Explain test: CI vs CD, health checks, feature flags, how I'd roll back

---

### Phase 9 — Real users and the write-up (week 18)
**Goal:** real people use it; the README tells the story.

Tasks
- [x] ~~Run free online coding sessions and take bookings through the app~~ dropped → Known limitations (README)
- [x] ~~Collect bugs and feedback; fix and log them~~ dropped with the sessions above
- [x] ~~k6 load test: e.g. 500 simulated users booking the last seats, record results~~ dropped → Known limitations (README)
- [x] "How I'd scale this" write-up (README)
- [x] Screenshots (README)
- [ ] Demo video: to do (me) (placeholder in the README)
- [x] Architecture diagram (Mermaid, README)
- [x] Final README

---

## 7. "How I'd scale this" write-up (explain, don't build)

Load balancing, reverse proxies, API gateways, horizontal vs vertical scaling, autoscaling, read replicas, sharding, partitioning, replication, pub/sub and event-driven architecture, eventual consistency and the CAP theorem, distributed locks, the saga pattern, multi-region deployment, disaster recovery and backups, SLOs and SLIs.

**Skipped for now:** Kubernetes, Helm, Terraform, service discovery, leader election, chaos engineering, clock skew, and other senior infrastructure topics.

---
