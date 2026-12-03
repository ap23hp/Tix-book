# Quality Notes

Testing approach, accessibility checks, known issues and things to review.

## Code quality tools
- **web/**: ESLint (from Next.js) + Prettier. Scripts: `lint`, `format`, `format:check`.
- **api/**: ESLint (typescript-eslint recommended) + Prettier. Scripts: `lint`, `format`, `format:check`, `build`.
- AGENTS.md is excluded from Prettier because `next dev` regenerates it.

## Database limits (Neon free plan)
- 100 CU-hours of compute per month, 0.5 GB storage, 5 GB transfer. Compute sleeps after 5 minutes idle.
- ✅ (phase 4) Risk avoided: a cron job querying the database every minute would keep it awake 24/7 (~180 CU-hours/month, over the limit). Hold expiry is lazy instead (decision 035): no scheduled queries.
- Keep `/health` free of database queries, so uptime monitoring doesn't wake the database.
- Phase 6 (estimate, to measure): pg-boss polls while the API is awake, so Neon stays awake
  too. The 3-hourly wake-up (decision 052) adds about 80 awake hours ≈ 20 CU-hours a month.
  `/health` itself still has no query, but waking the API now starts pg-boss.
-I will have to design my  scheduled jobs around my database’s compute budget.

## Seed script (api/prisma/seed.ts)
- ⚠️ The seed script deletes ALL users, events and bookings before adding sample data.
- Development only. Never run `npx prisma db seed` against a production database.
- Run with: `npx prisma db seed` (inside api/)
- Creates: 5 users (2 organisers, 3 attendees), 6 events (paid/free, in person/online, draft, cancelled, sold out), 3 bookings.
- `faker.seed(42)` keeps the fake text the same every run.
- To do later: add a safety check so the script refuses to run in production (e.g. check NODE_ENV).

## Events API (api/src/routes/events.ts)
- Public endpoints hide `meetingLink` using Prisma `omit`. The link should only appear on a booked ticket (later ticket).
  - Possible improvement: use `select` (allowlist) instead of `omit`, so any new private field is hidden by default.
- GET /events/:id returns 404 for drafts and cancelled events, the same as for missing events (doesn't reveal hidden events).
- Seats left = seatLimit − seats taken (decision 005). Taken = the sum of `seats` in CONFIRMED bookings plus HELD bookings whose `holdExpiresAt` is still in the future. One function (`api/src/lib/seats.ts`) is used by both the event list and the event page, so they can't disagree.
- ✅ (phase 3) Expired holds no longer count as taken, even before the phase 4 cron job marks them EXPIRED.
- ✅ (phase 3) The event list includes seats left, using one `groupBy` query for the whole page (no N+1). A test with a 2-seat booking and an expired hold checks the list and the event page give the same number.

## Events API testing
- Tested manually with curl and the browser:
  - GET /events → 4 published upcoming events, sorted; drafts and cancelled hidden; no meetingLink
  - GET /events/:id → seatsLeft correct (28, and 0 for sold out); 404 for a fake id and for the draft
  - POST /events → 201 for valid data; 400 with field errors for invalid data; 400 for broken JSON
  - Unknown route → 404 JSON
- Automated tests moved to a separate ticket: needs Jest ESM setup, splitting app from listen, and a separate test database so tests don't touch dev data.

## API tests
- 5 tests (Jest + Supertest): /health; events list (published, upcoming, no meetingLink); event detail with seatsLeft; 404 for a missing event; POST invalid → 400 with field errors.
- Tests currently run against the dev database and only READ data (or fail validation before touching it).
- To do (follow-up ticket): separate Neon test branch + `.env.test` (and gitignore it); test for a valid POST → 201; draft → 404 test with its own test data.

## Known gaps
- ✅ Fixed in phase 2: POST /events took `organiserId` from the request body. The organiser now comes from the session, and Zod drops `organiserId` from the body (tested).
- ✅ Fixed in phase 2: POST /events was open to anyone. It now needs a logged-in organiser (`requireAuth` + `requireRole("ORGANISER")`).
- Open: `organiserId` is returned in public responses. Review what public endpoints should expose (privacy).
- Open: cover image is not yet required to publish (decision 007), because there's no image upload yet. Add the rule when uploads exist.

## Frontend testing (14 Nov 2026)
- Run: `npm test` in `web/` (Jest + React Testing Library, jsdom).
- Covered: price formatting (Free, £12, £8.50), time ranges in GMT and BST, category fallback,
  EventCard (title, venue, link, Online pill, Free, "Tomorrow").
- Not covered yet: async pages (list and detail) → Playwright end-to-end in phase 3.
- Accessibility: all 34 jsx-a11y recommended rules on; `npm run lint` passes.

## End-to-end and accessibility tests (22 Nov 2026)
- Run: `npm run test:e2e` in `web/` (Playwright, Chromium). It starts the local API and web
  app, or reuses ones already running. Needs the dev database with the seeded events.
- `e2e/browse.spec.ts`: open the first event on the list → its page shows the same title,
  the date and seats left; an unknown id shows "Event not found". Read-only.
- `e2e/a11y.spec.ts`: axe (WCAG 2.2 A + AA) on 9 pages, including the logged-in organiser
  pages and the "Discard changes?" dialog. No violations on 22 Nov. It signs up a throwaway
  `events-test-e2e-…` organiser; the API tests' cleanup deletes it.
- Manual keyboard pass (22 Nov): logical tab order, visible focus ring everywhere, skip link
  works, modal traps focus, closes on Escape and returns focus. Nothing to fix.
- Not in CI yet (phase 8). Automated axe checks find only part of the problems.

## Payments testing (phase 5, 23 Nov 2026)
- API tests never call Stripe: every network call goes through `stripeGateway` (`api/src/lib/stripe.ts`), which the tests replace. Webhooks are signed with a test secret using Stripe's own `generateTestHeaderString`, so the real signature check runs.
- End-to-end: "Pay" really creates a test-mode session and reaches checkout.stripe.com; then the test sends the local API a correctly signed webhook (what `stripe listen` forwards). Skips without a webhook secret.
- Manual check (23 Nov): a real local payment with the 4242 test card through `stripe listen` confirmed the booking.
- Production payments haven't been tested by me (no data may be created in production); to check by hand: book a paid event on the live site and pay with the 4242 card.

## Email and jobs testing (phase 6, 23–24 Nov 2026)
- API tests never call Resend: a `FakeEmailSender` records messages. They use their own
  pg-boss schema (`pgboss_test`), so a test job can never be sent by a running local API.
- Covered: sandbox allowlist, escaping, no ticket JWT or meeting link in emails, London time
  on a UTC server in BST and GMT, the job saved in the booking's transaction (rollback leaves
  none), one job per confirmation even for duplicate webhooks, reminders (timing, skipped
  for refunded/cancelled/started, rescheduled when moved), retries → dead letter with a real
  worker, permanent errors skipping retries, redrive, and the circuit breaker (fake clock).
- Manual checks: one real email through Resend (`npm run email:test`, 23 Nov: delivered to
  the inbox, escaping shown as text); a free booking through the running dev API (worker
  logged `skipped: sandbox`, test data deleted).
- Known limits: sandbox mode (only the Resend account's address receives email), Resend's
  click-tracking links on `resend.dev` (decision 049), reminders arrive ~21–24 h before the
  event (decision 052). Nobody is alerted about dead-lettered jobs yet (phase 8).
- Not checked by me: production email sending and the scheduled wake-up (read-only rule);
  check by booking a free event on the live site as yourself, and with "Run workflow".
- Seed users (24 Nov, read-only check): the seed has never set a password for any user (every
  version in git history), password login refuses users without a password hash, and Google
  login requires `email_verified`, which an `example.com` address can't get. No password is
  in the repo or its history.

## Door scanner and check-in (#67, 24 Nov 2026)
- API: every scan answer (valid, already used, refunded/cancelled/held, wrong event,
  invalid/expired), the reference typed loosely, another organiser's reference, ownership
  404 / attendee 403, and 10 simultaneous scans of one ticket (exactly 1 valid). The race
  test warms up the connection pool first; without that it passed with the bug in.
- Web: a component test per result (words, inside the live region), empty code, 404, no
  camera, refused permission, a QR seen by a (mocked) camera sent once, the camera stopped
  on "Stop camera" and when the page is hidden (`<Activity>`).
- E2E: dashboard → scanner, paste the QR token → valid, the reference → already used,
  another organiser → 404, an attendee → "only organisers"; axe on the scanner page.
- Not tested automatically: a real camera reading a real QR code (jsdom and headless
  Chromium have no camera). To check by hand: open the scanner on a phone over HTTPS
  (a Vercel preview), scan a ticket from another screen.
- Flaky once in 5 full e2e runs: on a cold dev server with 4 workers, the scanner page took
  more than 15 s to compile on its first visit (still on the dashboard). Passed in the
  other runs; same cause as earlier cold-start notes.
- Not checked: the migration on production (read-only rule; it runs when the PR is merged).

## Ticket QR size (#71, 24 Nov 2026)
- Found in a real-phone test: the scanner only read the ticket QR when it was zoomed.
  Measured: 315-character JWT → QR version 13 (69 × 69), drawn at 176 px (~2.4 px/module).
- Now (Playwright): 384 px on a laptop, 292 px in the card and 358 px full screen on a
  390 px phone, with a 4-module quiet zone in the SVG. Decision 057 has the token options.
- Tests: the quiet zone and version 13 / error correction M (from the SVG's size), full
  width with no padding, full screen opens and closes, one image only; e2e measures the
  widths; axe runs on the full-screen dialog.
- Not tested automatically: a real phone camera reading a real phone screen (glare,
  brightness, distance). To check by hand (see the PR).
- ✅ (#73) The scanner asked the camera for no resolution (Chromium then gave 640 × 480).
  It now asks for 1920 × 1080 as an ideal (decision 058).

## Scanner camera resolution (#73, 24 Nov 2026)
- Tests: the constraints are exactly back camera + ideal 1920 × 1080 with no min, max or
  exact; `getSettings()` read and logged in development only; a fake camera that gives
  1280 × 720 still opens; the camera still stops on hide.
- Chromium fake camera: no size → 640 × 480, ideal → 1920 × 1080, impossible `min` →
  OverconstrainedError, impossible `ideal` → still opens.
- Not tested: a real phone camera (what size it gives, and whether 1080p detection is
  fast enough). To check by hand: see the PR.
- Flaky once again: `scan.spec.ts` failed in 1 of 3 full e2e runs (passed alone and in the
  next full run). It doesn't use the camera. The error text wasn't kept (my command cut
  the output), so the cause isn't confirmed; probably the cold-start compile noted above.

## Scanner on a phone (#75, 25 Nov 2026)
- Reproduced at 390 × 844 before the fix: camera view 611–953 px (68% on screen), result
  after a scan 985–1113 px (off screen). After: camera 334–676, result 692–820.
- E2E `scan-phone.spec.ts`: a **real camera scan**. Chromium's fake camera plays a video of
  the ticket's QR code, and the test checks the camera and the result are fully in the
  viewport, focus is on "Stop camera", axe passes at phone width with a result showing, and
  the paste-in box can still be reached.
- Unit: scroll on start (smooth / instant with reduced motion), the panel is what scrolls,
  focus stays on the same button, the result comes right after the video in the panel.
- Not tested: phones shorter than 844 px (the result is ~24 px from the bottom), and real
  phone browsers (only Chromium).

## Redis cache and rate limits (#77, 25 Nov 2026)
- Tests use an in-memory store (`MemoryStore`) and a fake clock; they never touch Redis, even
  when Upstash keys are in `.env` (`NODE_ENV=test` always picks memory).
- Cache (API, dev database): the second request comes from the cache; seats left changes
  after a booking without any invalidation (page and list); an API edit, back to draft, and a
  new event show at once; "not found" isn't cached; searches aren't cached; an event that
  started after caching is dropped; Redis down → still 200 from Postgres, edits still work;
  a poisoned cache (100 seats for a 1-seat event) doesn't let a booking through.
- Rate limits: each route's limit, Retry-After, another IP unaffected, the next window;
  login wait from 5 failures (from different IPs), doubling, capped at 15 minutes, cleared by
  success, forgotten after 24 h, the same for unknown emails; Redis down → still limited
  (memory) and still able to log in.
- Store: expiry, counters, the 10,000-key cap, the key prefix (dev ≠ production, no host in
  it), the circuit breaker (3 failures → not called, trial after 30 s).
- Breaking on purpose: 6 breaks, each failed a test (see LEARNING_LOG).
- Not tested automatically: the real Upstash store (to run by hand once keys exist); the
  "version read before the database" race (hard to time in a test); the right
  `TRUST_PROXY_HOPS` on Render (from the startup log after deploy).
- Local timing after (memory store, not Upstash): list and event page 40 → 23 ms median;
  search unchanged at ~43 ms (not cached).

## "[proxy]" log diagnostics (#79, 26 Nov 2026)
- The `[proxy]` lines didn't appear on Render after 9038a2e; cause not found in code
  (decision 066). Added an "armed" startup line and one "limit reached" line. Tests: the armed
  text, counts only (no address), N lines then ONE limit line then nothing, `/health` doesn't
  use up the count, and the real app logs on `/api` but not `/health`. Breaking on purpose
  (no limit line) failed a test.

## Rate limits off in production (#81, 26 Nov 2026)
- **Rate limits were off in production from #78 until this fix.** Every request on Render
  arrives on loopback (`[proxy] ... loopback=true`), and loopback was exempt by default
  (decision 067). Now exempt only with `RATE_LIMIT_EXEMPT_LOOPBACK=true`.
- Tests: only exactly `true` (trimmed) turns it on; without it a loopback connection gets
  429 after 10 logins; with it, it doesn't; the tests' setup file turns it on. Breaking on
  purpose (on unless "false") failed 2 tests.
- Not tested automatically: that limits really apply on Render after deploy (to check by
  hand, without writing to the production database).

## Test prefixes (#83, 26 Nov 2026)
- Prefix guard: finds every file's cleanup prefix and fails on any overlap. Breaking on
  purpose (putting `auth-test-ratelimit-` back) failed it and named the overlap.
- Proof: full `npm test` in parallel 3 times (07:47:04, 07:47:26, 07:47:47 UTC) and
  `--runInBand` once (07:48:08): 209/209 each time. Before the fix, 2 parallel runs out of 2
  failed 4 tests each.

## Per-user limits for holds and ticket checks (#85, 26 Nov 2026)
- Tests: two users on one IP don't share the hold limit; one user is limited across IPs;
  anonymous holds and a made-up cookie get 401 and are never counted (a logged-in user on the
  same IP still has the whole limit); ticket checks 120 per user, another organiser on the same
  IP unaffected; attendees counted before the 403. The per-IP login and sign-up tests still pass.
- Breaking on purpose (`limitByUser` counting by IP again) failed 4 tests.
- The two ticket-check tests make 120 logged-in requests (a session lookup each, remote dev
  database), so they have a 30 s timeout instead of Jest's 5 s.
- Not tested automatically: the limits in production (the 26 Nov test covered login only).

## Late and missed reminder logs (#87, 26 Nov 2026)
- Fake clock (`now` passed in) and a collected `log`: 2 h 5 m late → `sent late by 2h 5m`;
  exactly 15 minutes late and on time → no line; late but skipped by the sandbox → no "sent"
  line; event started 1 minute ago → `missed` line and no email; no line contains `@`.
  `formatDelay`: 2h 5m, 0h 16m (seconds dropped), 26h 0m.
- Breaking on purpose, 3 times (file restored from a copy, checksum checked): `>` → `>=`,
  logging "sent late" for sandbox skips, and removing the "missed" line. Each failed 1 test.
- Full `npm test`: 217/217 in 2 of 3 runs; 1 unrelated failure in `events.test.ts` in the
  other (see Open questions).
- Not tested automatically: the lines on Render (they appear only when a reminder is late).

## Redis cache, production timing (#87, 26 Nov 2026)
- Same script as the baseline (decision 060), GETs only, from my laptop, 3 runs at
  12:41–12:42 UTC, right after a cold start (27 s). Median ms (endpoint − `/health`):

| Run | `/health` | list | search (not cached) | event page |
|---|---|---|---|---|
| 1 | 43 | 51 (+8) | 47 (+4) | 51 (+8) |
| 2 | 83 | 68 (−15) | 63 (−20) | 69 (−14) |
| 3 | 57 | 67 (+10) | 61 (+4) | 66 (+9) |
| Baseline (25 Nov, before cache) | 80–133 | 89–111 | 103–135 | 73–146 |

- 0 failures in 480 requests. Today's network was faster than on 25 Nov, so compare
  "endpoint − `/health`", not the raw numbers.
- What it says: as expected in decision 060, the cache makes no difference you can see from
  my laptop. The cached list and event page are no faster than search, which isn't cached;
  the API's own work is a few ms and the network noise (±20 ms between runs) is bigger.
- Not checked from here: that Render really uses Upstash (the startup line
  `[redis] cache and rate limits use:` in Render's logs says which store).

## Prisma pool (#87, 26 Nov 2026)
- Test: the options (5, 5000 ms); a real query still works; a full 1-connection pool with the
  same options rejects with a timeout in under 2 s. Breaking on purpose (timeout 0) failed 2
  tests. Full `npm test` with the new pool: 221/221, locking tests included.
- Not tested: a real burst on Render.

## Indexes and N+1 (#89, 26 Nov 2026)
- EXPLAIN ANALYZE before/after on seeded dev data: decision 071 (table) and
  `docs/perf/explain-*.txt`. Each plan changed from Seq Scan to the new index.
- Seed guard: refuses when the host doesn't match `SEED_ALLOWED_HOST`, and when `RENDER` is
  set (both tried). It refuses to seed twice; `--clean` deletes only `perf-seed-` users and
  their events and bookings.
- `query-count.test.ts`: 1 row vs 10 rows give the same SQL query count for My tickets, My
  events, the organiser dashboard and public search. Breaking on purpose (a lookup per
  booking in `/bookings/mine`): 6 → 15 queries, test failed.
- Full `npm test` with the seed data in dev: 225/225.
- Not measured: production (tiny tables there, and no writes allowed); search (`ILIKE`)
  isn't helped by these indexes.

## Cache-Control and Core Web Vitals (#91, 30 Nov 2026)
- `cache-headers.test.ts`: list, search and event page include `seatsLeft` and get
  `private, no-store` (no `public`, no `s-maxage`); My events, my event, its bookings, my
  bookings → `private, no-store`; 404, 400, 401 and an unknown route → `private, no-store`;
  logout → no-store. Breaking on purpose: no default middleware failed 3 tests (26 Nov); a
  public CDN header put back on the list failed 1 (30 Nov, after switching to option B).
  Checked by hand through the local Next rewrite on 30 Nov (before option B): `/auth/me` 401
  `private, no-store`.
- `Skeletons.test.tsx`: loading status, 3 filter placeholders, 6 cards. Breaking on purpose
  (back to 3 cards) failed 1 test. Web 189/189, API 225/225 (229/229 after rebasing on #90).
- **Core Web Vitals** (`node scripts/vitals.mjs <base> 5`, headless Chromium, median of 5
  fresh visits; mobile = 4× CPU, 150 ms / 1.6 Mbit/s):

| | Desktop home LCP / CLS / INP | Desktop event LCP / CLS | Mobile home LCP / CLS / INP | Mobile event LCP / CLS |
|---|---|---|---|---|
| Production, before (26 Nov) | 704 ms / 0.05 / 32 ms | 604 ms / 0.004 | 1388 ms / 0.042 / 40 ms | 1352 ms / 0 |
| Local prod build, before (`main`'s skeleton) | 452 ms / **0.07** / 48 ms | 404 ms / 0 | 1052 ms / 0.043 / 72 ms | 956 ms / 0.02 |
| Local prod build, after (this branch) | 500 ms / **0** / 64 ms | 412 ms / 0 | 996 ms / 0.043 / 80 ms | 964 ms / 0.02 |
| **Production, after (30 Nov, `486e117`)** | 804 ms / **0** / 32 ms | 720 ms / 0.004 | 1568 ms / 0.042 / 56 ms | 1424 ms / 0 |

- What it says: every number was already "good" (LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms). The
  skeleton fix removes the desktop home shift (0.07 → 0). LCP and INP differences between
  runs are noise (tens of ms). Local and production can't be compared with each other (no
  network to Vercel and Render locally).
- Production "after" (30 Nov, after #92 deployed): desktop home CLS 0.05 → **0**, as the local
  builds predicted. LCP is ~100–200 ms higher than on 26 Nov on every page, including the
  event page the change didn't touch, so I read it as network and Render noise between days,
  not the change (the CDN cache was never on the first page load: Server Components call
  Render directly). Everything is still "good". Previews couldn't be measured (Vercel login,
  302).
- Production headers after deploy (30 Nov, read-only `curl`): `/api/v1/events`, `?q=a`, one
  event → 200 `private, no-store`; `/auth/me` → 401 `private, no-store`; all
  `x-vercel-cache: MISS`.
- Not fixed: mobile home CLS 0.043 and mobile event 0.02 (a different shift; within "good").

## Flaky events test (#93, 30 Nov 2026)
- Reproduced before the fix (output kept): `GET /api/v1/events/:id › returns one event with
  seatsLeft` → expected 200, received 404, in 1 of 2 full runs (228/229).
- Fix (decision 074): the two tests that read the whole list now create their own events
  (published upcoming, draft, published past; one event for `/:id`) and read only those.
- Breaking on purpose (`routes/events.ts` copied first, restored and checksum checked each
  time): removing `status: "PUBLISHED"` failed "returns only published, upcoming events";
  removing only the `startsAt > now` query filter failed nothing, because the route drops
  started events again after the cache; removing both failed the same test.
- After the fix: 3 full parallel `npm test` runs, 230/230 each; no `*-test-` rows left in dev.

## CI, Docker and graceful shutdown (#93, 30 Nov 2026)
- **Checked locally:** the workflow files parse (4 CI jobs, CodeQL). The drift check on dev: "No difference detected", exit 0; with a column added to
  `schema.prisma` on purpose (file copied, restored, checksum checked): exit 2. `prisma
  generate` works with no `DATABASE_URL` (as in the Docker build). `next build` succeeds
  with the API not running (no API calls at build time).
- **Not checkable locally** (no Docker on this laptop, decision 077): the image build, the
  container checks, and the service-container runs. They're checked by the first CI run.
- **First CI run on #96 (30 Nov):** `api`, `web`, `e2e`, CodeQL passed. `api-docker` failed
  at "Has no dev dependencies": typescript was in the image (it had become healthy and ran
  as uid 1000; the SIGTERM step was skipped). Cause: `@prisma/client`'s optional peer
  dependencies are `devOptional`, kept by `--omit=dev` (decision 077). Checked on a copy
  (Windows): `--omit=dev` 384 MB with typescript and prisma; `--omit=dev --omit=optional`
  124 MB without them; `dist/app.js` and `dist/lib/jobs.js` load and argon2 hashes. Fix:
  `--omit=optional`, the check also fails on the Prisma CLI and prints the size, and a new
  step loads the app and runs argon2 inside the (Linux) container.
- **Second CI run on #96 (1 Dec):** `api-docker` passed (`node_modules` 128M, smoke step
  "app.js, jobs.js and argon2 loaded", SIGTERM → requests, jobs, database done, exit 0 in
  ~0.11 s). `e2e` failed: `scan-phone.spec.ts:87`, result at 719–847 on 844 px, same on
  retry; it had passed on 17c467e (2.5 s). Not date-dependent: the card measured 128 px for
  all 1,440 times and 303 references with the app's built fonts at 342 px. Cause (traced
  with `scrollY` and page height at each change): the page is at the bottom when the camera
  starts, "Starting the camera…" (28 px) disappears and the browser pulls the scroll back
  28 px, then the result is added below the fold. Locally Chromium's scroll anchoring
  scrolled forward again (pass); with `overflow-anchor: none` the local run failed at
  exactly 719–847. Fix: reserve 152 px for the result while the camera is on (decision 059
  update); tallest result measured: "Already used" 152 px, every "Not valid" 128 px.
  Breaking on purpose (component copied, restored, checksum checked): without the reserve
  the updated phone test fails at 719–847; with it, 3 runs pass, result at 567–719, and the
  full e2e passes 20/20. The phone test now also checks the "Already used" result (the
  camera reads the same QR again after 4 s), with reduced motion and scroll anchoring off.
- `booking.spec.ts:23` (real Stripe Checkout) is skipped in CI on purpose in both runs
  (no `STRIPE_SECRET_KEY`, decision 076).
- **Third CI run on #96 (1 Dec):** `web`, `e2e` (phone fix confirmed), `api-docker` passed;
  `api` failed: `locking-lab.test.ts:109`, max attempts 1 (expected > 1); the oversell checks
  passed. Cause: the test hoped for contention. A version conflict needs two transactions to
  read before either writes; against Neon (~20 ms a query) the 15 requests always overlapped,
  against CI's local Postgres (~0.1 ms) each could finish before the next read, and only 5
  run at once anyway (pool of 5, decision 070). Fix (test and lab code only, production
  booking code untouched): an optional `afterRead` hook in the lab function and a barrier in
  the test, so the first 5 transactions all read the same version before any writes. The
  15-request test now asserts ≥ 4 requests needed more than one attempt (counted on every
  request: a retried one can still lose to a queued request and be "sold out", so "a winner
  retried" couldn't be guaranteed there); a new 2-request test asserts attempts exactly
  `[1, 2]` and both booked. Breaking on purpose (`MAX_ATTEMPTS = 1`, file copied, restored,
  checksum checked): 2 tests fail (3 booked instead of 5; the 2-request test). Locally 50
  runs of the file: 50/50; full API suite 231/231. Not reproducible locally without CI's
  fast database, so the next CI run is the real check.
- **Separate, not fixed in #96:** "A worker process has failed to exit gracefully" in every CI
  run of the API tests (#97).
- **e2e against the production build** (`CI=1`, the dev database, as local e2e always ran):
  3 runs, 20/20 each, 54–84 s, no retries used. The flaky `scan.spec.ts` failures were
  both on a cold dev server; 3 clean runs are evidence, not proof (it failed 1 in 3–5 runs
  before). In CI one more test skips: the real-Stripe pay test (decision 076).
- **Graceful shutdown tests** (5, no database): order, second signal, failing step, deadline,
  and a real HTTP server where a slow request gets its answer before close finishes. Broken
  on purpose 4 times (file copied, restored, checksum checked each time): close not
  waiting → 1 failed; jobs before requests → 4 failed; no deadline exit → 1 failed; a failed
  step stopping the rest → 1 failed.
- **`[proxy]` diagnostics removed:** full `npm test` after removal: 24 suites, 230/230.
- Render's docs (read 30 Nov): SIGTERM, then SIGKILL after the shutdown delay (default 30 s,
  `maxShutdownDelaySeconds` 1–300). Not stated: whether a free instance's spin-down sends
  SIGTERM. Not checked yet: the shutdown lines in Render's logs after the next deploy.

## Jest worker "failed to exit gracefully" (#97, 2 Dec 2026)
- **Cause:** `locking-lab.test.ts`, deadlock test: `Promise.race([ready, setTimeout(r,
  8_000)])` never cleared its timer. The test finishes in under a second, so the timer kept
  that Jest worker alive for up to 8 s more. When the whole run ended first, Jest waited
  0.5 s, force-killed the worker and printed the warning.
- **Why only in CI:** CI's run is short (Jest: 13.5 s). On #96's last `main` run
  (`46676862395`; log clock times, Jest started at about 15:16:10.6), `locking-lab` passed
  at 15:16:19.8 (about 9 s into the run), the last file at 15:16:23.5 (about 13 s), and the
  warning came at 15:16:24.1: the timer (due at the latest about 15:16:27.8, about 17 s into
  the run) was still pending. *(Corrected 2 Dec, #101: the first version gave these clock
  times as seconds into the run.)* Locally a full run takes ~41 s (Neon over
  the network), so the timer always fired long before the end. A full local run never
  showed it, not with 3 workers and not with CI's missing env vars either.
- **Why `--detectOpenHandles` didn't find it:** it forces one process (`--runInBand`), so
  there's no worker to force-kill; Jest just waits for the timer and exits. No report.
- **Reproduced locally** by making `locking-lab` one of the last files:
  `npm test -- locking-lab health csrf --maxWorkers=2` → warning 3/3 runs. Control without
  `locking-lab` (`health csrf errors`): 0/2.
- **Fix:** a `waitAtMost(promise, ms)` helper that clears its timer in `finally`; both
  safety timers in the file use it (the barrier already cleared its own, this copy didn't).
  No assertion changed. After: repro command 0/3; full `npm test` 24 suites, 231/231.
- **Broken on purpose:** `clearTimeout` removed from the helper (file copied first, restored,
  checksum matched) → warning back 3/3.

## Open questions
- **`npm start` ran twice, about 20 s apart, in one Render deploy (2 Dec 2026), cause not
  found.** To check: filter Render's logs by instance (two instances, or one restarted?).
- **`[proxy]` lines missing on Render (26 Nov 2026), cause not found** (decision 066). The
  log was removed in #93 once `TRUST_PROXY_HOPS` was set, so this stays unexplained.
  Also not explained: Render stayed awake from 06:05:39 to 06:22:01 UTC with no wake-api run.
- **wake-api schedule is irregular (seen 26 Nov 2026): kept as a known limitation (#87,
  decision 069).** About 4 of 13 slots ran, 0.5 to 2.3 hours late; GitHub delays and drops
  scheduled runs. Late and missed reminders are now logged. The 06:05–06:22 wake above is
  explained by other traffic: two wake-api runs found the API already awake (curl under 2 s).
- **`events.test.ts`: 1 test failed once in a full `npm test` (26 Nov 2026). Fixed in #93**
  (decision 074): reproduced on 30 Nov, `GET /:id` read another file's event, which that file
  deleted mid-test (404). See "Flaky events test" above.
- **Cold dev database: 13 timeouts in one local run (30 Nov 2026), not fixed (local only).**
  The first `npm test` after Neon's dev branch had been idle failed 13 tests on Jest's 5 s
  limit (`query-count`, `dashboard`, `bookings`); the next run passed. `query-count.test.ts`
  timed out in `beforeAll` while still inserting, so its `afterAll` hit a foreign-key error
  and left 13 `querycount-test-` users and 10 events in dev; the next run's cleanup removed
  them. CI uses a fresh local Postgres (decision 075), so this can't happen there. Locally: if
  a first run times out, run it again before reading anything into the failures.
- **API tests clean up each other's data when run in parallel (seen 26 Nov 2026). Fixed in
  #83:** new prefixes `ratelimit-test-` and `cache-test-`, and `test-prefixes.test.ts` fails
  if a file's prefix is the start of another file's. `auth.test.ts` deletes every `auth-test-` user, which includes `rate-limit.test.ts`'s
  `auth-test-ratelimit-` user; `events.test.ts` deletes every `events-test-` user and event,
  which includes `event-cache.test.ts`'s `events-test-cache-` data. Two full `npm test` runs
  failed 4 tests each, in a different file each time (right password → 401; cache tests);
  `npm test -- --runInBand` passed 203/203. Fix: prefixes that don't start with another
  file's prefix.
- **Vercel and `?limit=100` (20 Nov 2026): no longer happens (checked 26 Nov 2026).** Through
  Vercel it now returns the correct 400, with `x-vercel-cache: MISS`. Cause not confirmed;
  most likely an older API deploy or a cached response at the time. `GET /api/v1/events?limit=100`
  through the Vercel rewrite (tix-book.vercel.app) returned events, but the same request to
  Render directly returned the correct 400 (limit must be 1–50). Possible causes to check:
  Vercel serving a cached response, the rewrite changing the query string, or an older API
  deploy behind the rewrite. To investigate: compare the response headers of both requests
  (cache headers, which deploy answered) and repeat it with a cache-busting parameter.
- **One-off `fetch failed` in an e2e run (23 Nov 2026), not reproduced.** In the first cold
  run of phase 5b, the web server logged "Switched to client rendering because the server
  rendering errored: fetch failed" twice (a Server Component couldn't reach the local
  API). All 16 tests still passed. It did not happen in the next two cold runs (one on
  `main`, one on the branch). That run started seconds after I stopped a local API whose
  `tsx` child was still holding port 4000. To check if it happens again: which page, and
  whether the API had answered /health yet.

## Structured logs and request IDs (#101, 2 Dec 2026)
- **New tests** (`logging.test.ts`, 15, no database, no network): JSON shape (level label,
  ISO time, no pid/hostname); redaction of cookie, authorization, set-cookie, password,
  token, email; connection string and Neon/Upstash host removed from a logged error's
  message and stack (cause included); silent in tests unless `LOG_LEVEL`; `getLogger()`
  across `await`s; 5,000 lines then `process.exit(0)` in a child process → all 5,000 on
  stdout; a UUID `X-Request-Id` on every response, different each time; an incoming
  `x-request-id` not reused; every line of a request has its `requestId`; the request line
  (method, path without query string, status, duration; no cookie or query values);
  `rndr-id` logged only when well-formed; a successful `/health` not logged; 500 body
  `{ error, requestId }` with the header's id, and the error logged with it; 400 body
  unchanged.
- **Broken on purpose** (file copied, restored, checksum matched each time; logging tests
  only): no `redact` paths → 1 failed; no `redactSecrets` in the error serializer → 2
  failed; `next()` without `AsyncLocalStorage` → 2 failed; path with query string → 1
  failed; incoming `x-request-id` reused → 1 failed; no `requestId` in the 500 body → 1
  failed.
- **Full `npm test`:** 25 suites, 246/246 (231 before + 15). No JSON log lines in the test
  output. Lint, Prettier and `tsc` clean.
- `kv-store.test.ts` no longer mutes `console.warn`: the Redis circuit message now goes to
  the logger, which is silent in tests.
- `npm audit` (2 Dec): critical, high and moderate findings, all in dev tools that were there
  before pino (Jest, ESLint, the Prisma CLI's `effect`, `cross-spawn`); none from pino. Not
  changed; never `--force`.
- **Not checked yet (after deploy):** whether Render's `level` filter uses our JSON `level`;
  whether Render sends `rndr-id` to a free service (an `rndrId` field on request lines
  would show it).

## `npm start` stopped graceful shutdown on Render (found 2 Dec 2026, fixed in #102)
- **What happened:** with Render's start command `npm start`, a stopped instance never ran
  our shutdown (decision 080). Restart at 11:03 and deploy at 11:08 (2 Dec): no
  `[shutdown]` line from the old instance, so it was ended by SIGKILL with requests, a job
  being sent and the database pool cut off. npm 10.9.2 forwards SIGTERM to its child, but
  the child is `sh -c "node dist/index.js"`; the signal never reached node (where exactly it
  stopped isn't proven).
- **After** changing the start command to `node dist/index.js` (11:08): restart at 11:10,
  new instance "API running" at 11:11:01, old instance `SIGTERM: stopping` → requests,
  jobs, database `done` at 11:11:06, about 20 ms in all. SIGTERM came about 5 s after the
  new instance was up; Render's docs say about 60 s.
- **Why CI couldn't catch it:** the `api-docker` job stops the container and expects exit
  code 0, but the Dockerfile's `CMD` already started `node` directly. Render's start command
  is a setting in Render, not in the repo, so no test ever ran it.
- **Fix (#102):** one command everywhere, `node --import ./dist/instrument.js dist/index.js`:
  Render's Start Command (changed by me after merge), the Dockerfile's `CMD`, and
  `package.json`'s `start` (decision 085).
- Seen in the same logs: `rndr-id` reaches a free service (the `rndrId` field is on request
  lines), and Render's JSON lines show our fields.

## Error monitoring and dead-letter alerts (#102, 2 Dec 2026)
- **New tests:**
  - `monitoring.test.ts` (16): off without a DSN and in tests; options (environment,
    release from `RENDER_GIT_COMMIT`, nothing personal collected, no tracing); `scrubEvent`
    on its own; with a real Sentry client and a fake transport, nothing personal or secret
    leaves (cookie, authorization, body password, query email, user, breadcrumb, a
    connection string in the message); a 500 sent once with its `request_id`, a 4xx not
    sent; alerts grouped (fixed message and fingerprint, `alert` tag, ids only);
    `SENTRY_VERIFY`; a given-up email job on both paths sends the same grouped event with
    job and booking ids and the secret removed; without Sentry it is still dead-lettered.
  - **In child processes:** an uncaught exception is sent, then exit 1, our shutdown
    doesn't run; an unhandled rejection is sent and still ends the process (exit 1);
    SIGTERM runs requests → jobs → database → the queued event is sent → monitoring done,
    exit 0. Started with `--import` plus the fallback import, monitoring starts once;
    without a DSN it logs "off" and starts.
  - `jobs.test.ts`: the dead-letter alert once on path (a) (permanent error) and once on
    path (b) (failed last attempt, `retryCount` 5 of `retryLimit` 5, an unexpected error
    too), never for attempts 1–5 or one that worked. With real pg-boss: one alert per
    dead-lettered job (from the last attempt only), none when a retry works; the job is
    `created` (waiting) in the dead letter queue, kept 30 days, and `redrive({ ids })`
    moves it back, it is sent, and the queue is empty again. The real dead letter queue
    has `retentionSeconds` 30 days.
  - `reminders.test.ts`: a missed reminder sends the `reminderMissed` alert with the
    booking id. `shutdown.test.ts`: monitoring is the last step; if it fails, exit 1 after
    every other step.
- **Broken on purpose** (file copied, restored, checksum matched each time): `beforeSend`
  doesn't scrub → 1 failed; 4xx captured too → 1; no `request_id` tag → 1; unhandled
  rejection mode `warn` → 1 (first hung Jest, see below); no monitoring shutdown step → 5;
  no fingerprint → 2; no test-run guard → 1. Dead-letter alerts: path (a) not alerted → 4;
  path (b) off by one (`>` instead of `>=`) → 3; alert on every failed attempt → 3;
  `includeMetadata` off (no `retryLimit`, so the last attempt can't be seen) → 1; the
  default 14-day retention → 2.
- **Changed in the PR (option B, decision 089):** the first version had a worker on the
  dead letter queue that reported and then completed each job. pg-boss's `redrive()` can't
  move completed jobs, so the worker, its tests and a hand-written re-send SQL file were
  removed; the email worker now sends the alert when it gives a job up.
- **Found while testing:**
  - My first fake transport made `flush()` return true straight away, so `Sentry.close()`
    didn't wait for a send in progress and the child-process tests saw nothing.
    `SENTRY_DEBUG=1` showed "Captured error event" with no send. Now the fake is built on
    Sentry's own `createTransport`, so queueing and flushing behave as in production.
  - Break `warn` left the child process running for ever, and Jest hung. Every child now
    has a time limit (SIGKILL), and a killed child reports no exit code, so it can never
    pass a test that expects exit code 1.
  - That limit was 15 s at first: in 1 of 5 full runs, 2 child tests failed with exit code
    `null` (killed). Timed: the child takes ~3.5 s on an idle laptop and 8–12 s with the
    CPU busy (it compiles TypeScript with tsx); it always printed the right lines. Raised to
    45 s (Jest limit 60 s). Then: 3/3 monitoring runs under load passed, the `warn` break
    still fails, 2 full runs passed.
  - An alert event (`captureMessage`) carries a stack trace, and Sentry sends the source
    lines around each frame: a secret written as a literal in the test showed up there,
    while the scrubbed `extra.reason` was correct. Our code holds no secrets, so the test
    now keeps the literal away from the frames; recorded in decision 087 with the machine
    details Sentry adds (CPU, memory, locale, package list).
  - The two alert events of one test arrive in either order (sent in parallel): matched
    by content, not position.
  - Sentry prints a `console.warn` once in `monitoring.test.ts`: Jest doesn't allow
    `module.register()`, so Sentry's diagnostics-channel hooks (used for spans) aren't
    registered. Only in Jest; we record no spans.
- **Full `npm test`:** 26 suites, 267/267 (twice). Lint, Prettier and `tsc` clean.
- **Not checked yet (after deploy):** the start-up check event in Sentry (environment
  `production`, release = commit); that the 3 alert rules email me; that Render's new start
  command still logs the shutdown lines; `pgboss.queue` shows `retention_seconds` 2592000
  for `email.dead-letter` (read-only SELECT).

## CodeQL alerts triaged (#109, 2 Dec 2026)
- **8 open alerts, all in production API code.** Read first, then sorted:
  - **#8 biased random (real, fixed):** `newReference` took `byte % 31`; 256 isn't a multiple
    of 31, so the first 8 characters came up 9 times in 256 and the others 8. Now
    `crypto.randomInt`. The comment also said 32 characters and "1 trillion" codes: 31^8 ≈
    853 billion.
  - **#5 Google callback not rate-limited (real, fixed):** made-up state cookie + query pass
    the state check, and each would make us call Google. Now `limitByIp("googleCallback")`,
    10 a minute (decision 068 update).
  - **Dismissed on GitHub (3 Dec 2026), a reason each:** #3 login (has `limitByIp`), #4 `/google`
    (no authorization or database work), #2 Stripe webhook (signature checked first; a limit
    would drop Stripe's retries), #6 cookie-parser (CSRF handled by `blockCrossSiteWrites` +
    SameSite=Lax), #7 and #1 Google cookies (`httpOnly` and `secure` come through the
    `googleCookieOptions` spread). All false positives except #2, dismissed as "won't fix".
  - **#10, re-raised after the fix (dismissed 3 Dec 2026, false positive):** CodeQL's scan
    of `main` after #110 marked #5 fixed, then opened #10 on the same callback handler,
    whose line had moved. The handler now has `limitByIp("googleCallback")`; CodeQL
    doesn't recognise our own limiter (same as #3). The 429 test failed with the limit
    removed, so the limit is real. Open CodeQL alerts after this: 0.
- **New tests:** references match the format and every character is equally likely
  (20,000 references, the two groups' averages within 5%); the callback gives 429 after 10
  a minute per IP; each Google cookie is `HttpOnly` and `Secure`.
- **Broken on purpose** (file copied, restored, checksum matched each time): `byte % 31`
  again → 1 failed; no limit on the callback → 1 failed; Google cookies without `secure` →
  1 failed.
- **Full `npm test`:** 27 suites, 270/270. Lint, Prettier and `tsc` clean.
