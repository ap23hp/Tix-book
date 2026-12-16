# Decisions

## 001 — ORM: Prisma
Date: 2 Nov 2026

**Options considered:** Prisma, Drizzle, TypeORM, plain SQL
**Decision:** Prisma
**Why:**

- small schema file, built-in migrations
- Type-safe client: TypeScript catches mistakes in queries
**Trade-off:** Prisma hides SQL and uses its own small schema language. Some queries (like row locking with SELECT ... FOR UPDATE in phase 4) will need raw SQL.
**Revisit if:** I end up writing raw SQL for most queries, or hit performance or connection problems I can't solve.

## 002 — Styling: Tailwind CSS, own components
Date: 2 Nov 2026

**Options considered:** Tailwind CSS, CSS Modules, a component library (MUI, shadcn/ui)
**Decision:** Tailwind CSS, with my own components (no component library)
**Why:**
- Works well with Next.js
- Building my own Button, Modal and seat picker shows frontend skill, including accessibility
**Trade-off:** Long class lists in JSX
**Revisit if:** Class lists become hard to read; then extract more components.

## 003 — Test runner: Jest
Date: 2 Nov 2026

**Options considered:** Jest, Vitest
**Decision:** Jest
**Why:**
- I've used Jest before
- Test syntax is almost the same in both, so the skills transfer
**Trade-off:** Jest needs extra setup to work with TypeScript.
**Revisit if:** The Jest + TypeScript setup becomes painful; Vitest is a quick switch.
## 004 — Tickets: one booking = one ticket (no separate tickets table)
Date: 2 Nov 2026

**Options considered:** Separate Ticket table (one row per seat) vs using the Booking itself as the ticket
**Decision:** A confirmed booking is the ticket. One booking reference and one QR code per booking, whatever the number of seats.
**Why:**
- Everything the ticket screen shows (event, seats, paid, status, reference) is already on the booking
- Two tables with the same data would need updating in two places, and could go out of sync
- Matches the wireframes: one QR for a 2-seat booking
**Trade-off:** People in the same booking can't be checked in separately at the door.
**Revisit if:** I add per-seat tickets or door check-in (listed under Later).

## 005 — Seats left: calculated, not stored
Date: 2 Nov 2026

**Options considered:** A `seatsLeft` counter column vs calculating from bookings
**Decision:** Store only `seatLimit`. Seats left = seatLimit − seats in HELD and CONFIRMED bookings.
**Why:** A counter can go out of sync (e.g. the booking saves but the counter update fails), which could oversell seats. Calculating always matches the real bookings. Correct first, fast later.
**Trade-off:** An extra count query each time seats left is needed.
**Revisit if:** It becomes slow; fix with indexes or caching.

## 006 — Money stored as integer pence
Date: 2 Nov 2026

**Options considered:** Decimal pounds (12.50) vs integer pence (1250)
**Decision:** Integer pence, in a field named `pricePence`. 0 = free.
**Why:**
- Decimals in JavaScript aren't exact (0.1 + 0.2 = 0.30000000000000004)
- Integers avoid rounding errors in totals and refunds
- Stripe also uses the smallest currency unit, so no conversion needed
**Trade-off:** Must divide by 100 whenever displaying a price.
**Revisit if:** Multiple currencies with different smallest units are needed.

## 007 — Conditional rules: nullable in the database, enforced by the app
Date: 2 Nov 2026

**Decision:** Fields that are only required in some cases are nullable in the database, and the API enforces the rule:
- `venueName`, `venueAddress`, `doorsAt`: required only for IN_PERSON events
- `meetingLink`: required only to publish an ONLINE event
- `coverImageUrl`: optional for drafts, required to publish
- Only users with role ORGANISER can create events
**Why:**
- A database column can't say "required only sometimes", and a foreign key can't check another table's column (like role)
- Drafts can be saved unfinished: save now, complete later
**Trade-off:** The rules live in code, so they need tests to make sure they're enforced.
**Revisit if:** The same rule is needed in many places; move it into one shared validation function.

## 008 — Hold expiry: store the end time
Date: 2 Nov 2026

**Options considered:** Store when the hold started vs when it expires
**Decision:** `holdExpiresAt` on the booking (now + 5 minutes, set by the server). Nullable, because free bookings skip the hold.
**Why:**
- The cron job's query is simple: status = HELD and holdExpiresAt < now
- The frontend countdown uses the server's time, not a local 5:00
**Trade-off:** Each hold’s end time is fixed when it’s created.
**Revisit if:** Hold length needs to vary per event.

## 009 — Booking stores price per seat at time of booking
Date: 2 Nov 2026

**Options considered:** Read the price from the event vs store it on the booking
**Decision:** `unitPricePence` on the booking. Total = unitPricePence × seats (calculated).
**Why:**
- Organisers can change the event price later; existing bookings must keep the price they paid
- Total is calculated, not stored, so it can't go out of sync (same idea as decision 005)
**Trade-off:** The price exists in two places (event's current price, booking's paid price), but they mean different things.
**Revisit if:** Booking fees or discounts are added; then store totalPence as well.

## 010 — Idempotency key on bookings
Date: 2 Nov 2026

**Decision:** The frontend creates a UUID when the seat sheet opens and sends it with every "hold seats" request. The booking stores it in `idempotencyKey` with a unique constraint.
**Why:**
- Double taps, slow networks and retries could create two bookings
- The unique constraint makes the database reject duplicates, even if both requests arrive at the same moment
- The server returns the existing booking, so the user sees one booking, no error
**Trade-off:** Extra column and handling in the API.
**Revisit if:** Other actions (like payment) also need protection from repeats.

## 011 — Database region: Frankfurt
Date: 4 Nov 2026

**Options considered:** Neon London vs Neon Frankfurt
**Decision:** Frankfurt (AWS Europe Central 1)
**Why:**
- Render (API host) has no London region; its only European region is Frankfurt
- The API talks to the database many times per request; users talk to the API once. So the database goes next to the API, not next to the users
**Trade-off:** Users in London are slightly further from the API than they would be with a London host.
**Revisit if:** The API moves to a host with a London region.

## 012 — Database connection: sslmode=verify-full
Date: 5 Nov 2026

**Options considered:** sslmode=require vs sslmode=verify-full
**Decision:** verify-full, in both .env and .env.example
**Why:**
- Encrypts the connection AND verifies the server's certificate, protecting against man-in-the-middle attacks
- The pg package warned that `require` will become weaker in a future version; being explicit keeps it strict
**Trade-off:** If the certificate can't be verified (e.g. an unusual network setup), the connection fails instead of falling back to a weaker mode. That's the safe behaviour.
**Revisit if:** A hosting platform needs a different SSL setting.
## 013 — API hosting: Render free plan, database on Neon
Date: 6 Nov 2026
 
**Options considered:** Render (long-running server), Vercel Functions (serverless), Fly.io, Railway, Koyeb
**Decision:** Express API on Render's free web service; PostgreSQL on Neon's free plan
**Why:**
- A long-running server suits the work coming in later phases: releasing expired seat holds, scheduled reminders, job queues
- Fly.io, Railway and Koyeb have no free compute for new accounts
- Neon's free plan is permanent (Render's free Postgres expires)
**Trade-off:** Render's free service sleeps after 15 minutes without traffic and takes about a minute to wake. The frontend handles this with a timeout and a "server may be waking up" Retry screen (decision 017).
**Revisit if:** Real users arrive and the cold start hurts them; a small paid plan removes it.
## 014 — POST /api/v1/events stays open until auth
Date: 6 Nov 2026
 
**Options considered:** Add a temporary restriction now (API key, disable the route) vs leave it open until phase 2
**Decision:** Leave it open. `organiserId` in the request body is a temporary stand-in for the logged-in user.
**Why:**
- Phase 2 replaces this with real authentication and roles; a temporary lock would be thrown away
- Zod validation and the organiser-role check still reject bad input
**Trade-off:** Anyone who finds the API URL can create events (hiding the URL is not protection). Accepted because there are no real users yet.
**Revisit if:** The app is shared with real users before phase 2 is done.
## 015 — Frontend fetches data in Server Components
Date: 13 Nov 2026
 
**Options considered:** Server Components fetching on the server vs Client Components fetching in the browser (useEffect, or a library like TanStack Query)
**Decision:** Pages are Server Components that call the API on the server through a typed `fetchJson<T>()` helper. Only interactive parts will be Client Components.
**Why:**
- The API URL lives in a server-only environment variable (`API_URL`, no `NEXT_PUBLIC_` prefix), so the browser never calls Render directly and no CORS setup is needed
- Less JavaScript is sent to the browser; no loading flicker from useEffect
- One generic helper gives typed results everywhere
**Trade-off:** The response type is trusted (`as Promise<T>`), not checked at runtime. Every page view goes through the Next.js server.
**Revisit if:** The API response shape changes often; then validate responses with Zod.
## 016 — Keep Cache Components and Partial Prefetching (Next.js 16.4 defaults)
Date: 13 Nov 2026
 
**Options considered:** Keep the defaults `create-next-app` added vs turn them off
**Decision:** Keep `cacheComponents: true` and `partialPrefetching: true`
**Why:**
- Pages are partially prerendered: a static shell (header, title, skeletons) is sent instantly and event data streams in inside `<Suspense>`
- Partial Prefetching prefetches one reusable shell per route before a link is clicked
- Next.js plans to make these the default in the next major version
**Trade-off:** Stricter rules: uncached data must be inside `<Suspense>`, and the current time needs `await connection()` first (used for the "in X days" label).
**Revisit if:** These rules block a feature I need.
## 017 — 10-second fetch timeout and a Retry screen for the cold start
Date: 13 Nov 2026
 
**Options considered:** No timeout (wait for Render to wake) vs a short timeout plus an error page with Retry
**Decision:** `AbortSignal.timeout(10_000)` on every API call. On failure, `error.tsx` shows "The server may be waking up" with a Retry button that calls `retry()`.
**Why:**
- Without a timeout, a visitor could stare at a loading skeleton for a minute with no explanation
- The first request still wakes Render, so Retry usually works a few seconds later
- `retry()` re-fetches Server Component data; `reset()` would only re-render the same error (checked in the Next.js 16.4.4 docs)
**Trade-off:** A slow but working API (over 10 seconds) is treated as an error.
**Revisit if:** The API moves off a sleeping free plan.
## 018 — Frontend hosting: Vercel
Date: 13 Nov 2026
 
**Options considered:** Vercel, Netlify, Render (a second service)
**Decision:** Vercel Hobby, with the project's Root Directory set to `web`
**Why:**
- Built by the Next.js team, so Next.js features work without extra setup
- Every pushed branch gets its own Preview deployment; `main` deploys to Production
- Render's free plan allows only one free service, already used by the API
**Trade-off:** The Hobby plan is for personal, non-commercial use. Preview deployments need a Vercel login to view.
**Revisit if:** The project becomes commercial.
## 019 — Separate databases for development and production (Neon branches)
Date: 13 Nov 2026 (decided), 14 Nov 2026 (done)

**Options considered:** One shared database vs a Neon branch for dev vs a second Neon project
**Decision:** A Neon branch called `dev`, copied from the `production` branch. Render uses
`production`; my laptop's `api/.env` uses `dev`. Auto-delete is off for `dev`.
**Why:**
- Running the seed or `migrate dev` locally could change or wipe live data (it happened on 6 Nov)
- A branch starts as an exact copy of production (schema and data), so dev looks like the real thing
- Free plan allows 10 branches per project; a branch has its own connection string and compute
- `dev` can be reset from its parent if it gets messy
**Trade-off:** Both branches share the project's monthly compute allowance. Dev data drifts from
production over time.
**Revisit if:** I need a separate test database for automated tests (next: a Neon test branch).

## 020 — Seed safety: one transaction + an allowed-host guard
Date: 14 Nov 2026

**Options considered:** No protection; a "are you sure?" prompt; a NODE_ENV check;
an allowed-host check
**Decision:** The seed runs inside one interactive transaction, and refuses to start unless
the DATABASE_URL host equals SEED_ALLOWED_HOST (set to the Neon dev host in api/.env).
**Why:**
- On 6 Nov the seed crashed halfway and left the database empty; a transaction rolls back
  every step on failure
- A prompt can be clicked through, and NODE_ENV isn't set reliably on every machine;
  comparing the actual host checks the thing that matters: which database is about to be wiped
**Trade-off:** One more env var to set up on a new machine. Longer transaction limits
(maxWait 10s, timeout 20s) are fine for a one-off dev script, not for app code.
**Revisit if:** A test database needs seeding too; then allow a list of hosts.
## 021 — Frontend testing: Jest + React Testing Library; async pages tested end-to-end
Date: 14 Nov 2026

**Options considered:** Jest vs Vitest for the frontend; unit-testing the pages vs end-to-end
**Decision:** Jest + React Testing Library in `web/` (same runner as the API, decision 003).
Unit tests for `lib/format.ts`, component tests for `EventCard`. The async pages
(`app/page.tsx`, `app/events/[id]/page.tsx`) will be tested end-to-end with Playwright in phase 3.
**Why:**
- The Next.js docs (16.4.4) say Jest doesn't support async Server Components and recommend
  end-to-end tests for them; sync components and helpers can be unit tested
- `next/jest` configures the compiler, CSS and `next/font` mocks automatically
**Trade-off:** Until phase 3, the pages' data loading isn't covered by automated tests.
**Revisit if:** Jest gains support for async Server Components.

## 022 — Phase 1 scope changes: create-event form → phase 2, Lighthouse → phase 7
Date: 14 Nov 2026

**Decision:** The create-event form moves to phase 2; the first Lighthouse run moves to phase 7.
**Why:**
- `POST /api/v1/events` has no login yet (decision 014). A public form on the live site would let
  anyone create events with one click. It belongs behind organiser login.
- Lighthouse measures performance, which is phase 7's focus; measuring then gives before/after numbers.
**Trade-off:** Phase 1 ships without a way to create events from the UI (seed and API only).
**Revisit if:** Never needed; both are scheduled.

## 023: Auth approach (phase 2)
**Date:** 15 Nov 2026
**Decision:** Build email/password auth myself with database sessions (httpOnly cookie, session table in Postgres). Use Arctic only for the Google OAuth flow. Use a signed JWT later for ticket QR codes (phase 5).
**Options considered:**
- A. Build sessions myself (chosen)
- B. Better Auth (the most common library choice for new TypeScript projects in 2026)
- C. Clerk or Auth0 (managed services)
- JWT for login
**Why:**
- The project's goal is learning by building, and UK job ads test whether I understand OAuth, sessions and JWT, not a specific library.
- Sessions give instant logout and revocation. A JWT for login can't be revoked without adding server-side state, which removes its main benefit.
- A JWT fits tickets: a signed claim that a scanner can verify without the database.
**Trade-off:** More security risk and time than a library. At a company I'd use Better Auth or Auth0, because auth isn't the product.
**Cookies:** Vercel rewrites `/api/*` to Render, so the browser only talks to vercel.app and the cookie is first-party. This avoids Safari blocking cross-site cookies.

## 024: Password hashing
**Date:** 15 Nov 2026
**Decision:** Argon2id via the `argon2` npm package, OWASP minimum settings (19 MiB, 2 iterations, 1 thread).
**Options considered:** Argon2id (chosen), scrypt (built into Node, no extra package), bcrypt (older, limited to 72 bytes).
**Why:** OWASP's first choice for new systems. Minimum settings because Render's free plan has little memory.
**Trade-off:** A native package (prebuilt binaries) instead of zero dependencies with scrypt.
## 025: Who can be an organiser
**Date:** 15 Nov 2026
**Decision:** Anyone can choose ATTENDEE or ORGANISER at sign-up (default ATTENDEE).
**Options considered:** open choice (chosen); everyone starts as ATTENDEE and an admin promotes organisers.
**Why:** Simple, and fits running my own free coding sessions as an organiser. The API still checks the role on every protected route.
**Trade-off:** Anyone can publish events. If that becomes a problem, switch to admin promotion.

## 026 — Header gets the logged-in user on the server
Date: 2026-11-15
Options: (1) Server Component reads the cookie and calls /me with it
         (2) Client Component calls /me from the browser after load
Chose: 1
Why: The header arrives already showing the right state, with no "Log in" flash before
"Hi, name". The session check stays on the server. Cost: the header needs its own
<Suspense> (Cache Components rule), and Next makes one extra API call per page.
## 027 — Google login: authorization code flow + PKCE, in the API
Date: 2026-11-17
Options: (1) Code flow in our Express API with Arctic
         (2) Google's "Sign in with Google" button (ID token verified by the API)
         (3) Auth library (Better Auth / Auth.js)
         (4) Managed provider (Auth0, Clerk, Cognito)
Chose: 1
Why: Teaches the full flow (state, PKCE, code exchange). After Google, it creates the
same session as password login, so /me, roles and logout don't change. The callback
goes through the Vercel rewrite, so the session cookie stays first-party.
Trade-off: more code and security details to own. In a company I'd likely use a
managed provider or library.

## 028 — Don't auto-link Google to an existing password account
Date: 2026-11-17
Problem: we don't verify emails at sign-up. If someone signed up with your email and a
password, linking your Google login to that account would let them keep access
(pre-account hijacking).
Chose: if the email already has a password (or a different Google account), refuse
and show "Log in with your email and password". Link only accounts with neither
(e.g. seeded users). New Google users are ATTENDEE.
Later: email verification would make safe linking possible.

## 029 — CORS and CSRF
Date: 2026-11-17
CORS: no CORS middleware. The browser only calls tix-book.vercel.app (rewrite to
Render), so requests are same-origin; Next.js → Render is server-to-server. Not
adding CORS headers means other sites' JavaScript can't read our API's responses.
CSRF: no CSRF token. Protection = SameSite=Lax session cookie + JSON-only bodies +
GET never changes data + `state` on the Google callback. Defence in depth:
middleware rejects POST/PUT/PATCH/DELETE when Sec-Fetch-Site is cross-site or
same-site (Fetch Metadata). Requests without the header (non-browsers) are allowed.
Trade-off: very old browsers don't send Sec-Fetch-Site; they still get SameSite.

## 030 — Cursor pagination for the event list
Date: 2026-11-17
Options: (1) Offset (?page=2 → skip/take)  (2) Cursor (?cursor=<last seen>)
Chose: 2, keyset on (startsAt, id), opaque base64url cursor, "Load more" in the UI
Why: stable when events are added or removed (no duplicates or gaps), stays fast on big
tables, fits the month-grouped list. Response: { events, nextCursor }.
Trade-off: no "jump to page 5"; slightly more logic. An index on (status, startsAt, id)
will help in phase 7.

## 031 — Client state for toasts: React Context, no state library
Date: 2026-11-18
Options: (1) None: pass a toast function down through props
         (2) React Context + useState
         (3) Zustand (small global store, no provider)
Chose: 2. `ToastProvider` in the root layout keeps the list of toasts in its own
useState. The context holds only the `toast()` function, made once with
`useCallback(..., [])`, so it never changes.
Why:
- Any component, at any depth, needs to show a toast; passing a function through
  every layer (option 1) doesn't scale.
- Context's usual cost is that every component reading it re-renders when its value
  changes. Here the value never changes, so callers never re-render. A test checks
  this, and fails if the function is re-created.
- Built into React: no new package for one small piece of state.
- The root layout stays mounted across navigations, so a toast shown just before
  `router.push()` is still there on the next page.
- Most of the app's data is server state (events, bookings), fetched in Server
  Components (decision 015). That isn't a job for a client store.
Trade-off: the provider has to wrap the app, and `useToast()` throws outside it.
Zustand would avoid the provider and let components pick just the part they need.
Revisit if: several unrelated pieces of client state need sharing across pages
(e.g. a seat picker plus a basket), or Context re-renders show up as slow.

## 032 — Another organiser's event: 404, not 403
Date: 2026-11-22
Options: (1) 403 "You don't have permission"  (2) 404 "Event not found"
Chose: 2. `GET /api/v1/events/mine/:id` and `PATCH /api/v1/events/:id` give an
unknown id and someone else's event exactly the same 404 response. One shared
function, `findOwnEvent`, does the check for every "my event" route.
Why:
- A 403 admits "this event exists, it just isn't yours". For drafts that is a leak:
  nobody else should know they exist. The public GET /:id already treats drafts as
  404 (it doesn't reveal hidden events), so this matches.
- One answer for "missing" and "not yours" means the API never confirms whether an
  id exists. GitHub does the same for private repositories.
- Ownership is checked before validation, so another organiser doesn't even get a
  400 that would show our rules for someone else's event.
- Defence in depth: the update itself also filters on `organiserId`, so a bug in the
  check still couldn't change another organiser's row.
Trade-off: 403 is more precise and easier to debug ("not allowed" is clearer than
"doesn't exist"), and for published events, which anyone can see, the 404 hides
nothing. Logs on our side can still record the real reason if needed.
Revisit if: organisers can share events with co-organisers (then "you can see it but
can't edit it" becomes a real case, and 403 fits it).

## 033 — "My tickets" moves from phase 3 to phase 4
Date: 2026-11-22
Options: (1) an empty "My tickets" page now (2) build it in phase 4, with bookings
Chose: 2
Why:
- Nobody can book until phase 4, so the page could only ever say "no tickets yet".
  A link to a page that can never show anything makes the app look unfinished.
- What the page shows (booking reference, status, seats, QR code) is decided by the
  booking work in phase 4; an empty state built now would be rewritten then.
Trade-off: phase 3 ends without the attendee's side of "my pages"; attendees have
nothing of their own to see until booking exists. Issue #35 and PLAN.md are updated.
Revisit if: never needed; it's scheduled in phase 4.
## 034 — Preventing double booking: lock the event row (pessimistic)
Date: 2026-11-22
Options: (1) pessimistic: `SELECT ... FOR UPDATE` on the event row, then count and insert
         (2) optimistic: no lock; check a version at save time and retry on conflict
         (3) a database constraint alone (can't express "sum of seats ≤ seatLimit")
         (4) a stored seats-left counter updated atomically (rejected in decision 005)
Chose: 1. One transaction per booking: lock the event row, mark its expired holds
EXPIRED, count taken seats with the shared rule (`lib/seats.ts`), then create the
booking or answer 409.
Why:
- Everyone booking an event fights over the same row (high contention). With a lock,
  requests simply queue for milliseconds; with optimistic locking most of them would
  fail and retry (measured in phase 4b).
- Easy to reason about: inside the lock, the count can't change.
- Tested: 20 simultaneous requests for 5 seats → exactly 5 succeed. With `FOR UPDATE`
  removed, 10 seats were sold for 5 places.
Trade-off: raw SQL (Prisma has no FOR UPDATE), and bookings for one event run one at a
time. Each holds a connection while it waits, so transactions get 10s instead of
Prisma's 2s/5s defaults. Confirming a hold takes the same lock and reads the clock
after getting it, so a confirm at the moment a hold expires can't race a new booking.
Revisit if: one event gets so many bookings per second that the queue is slow (then a
queue or seat-level rows).

## 035 — Expired holds without a cron job
Date: 2026-11-22
Options: (1) a cron job every minute that marks expired holds EXPIRED
         (2) an in-process timer (setInterval) in the API
         (3) lazy expiry: decide by time when reading, save the status on the way
Chose: 3. Correctness never depends on the stored status: seats left already ignores
holds whose `holdExpiresAt` has passed (decision 005 rule, `takenWhere`). The status is
saved as EXPIRED whenever a booking is made for that event, a booking is read, a list is
read, or a confirm fails.
Why:
- Render's free plan sleeps after 15 minutes, so an in-process timer stops exactly when
  nobody is around, and an external cron would need a secret in Render.
- A cron querying every minute would keep Neon awake 24/7 (~180 compute hours/month, over
  the free limit, see QUALITY_NOTES).
- Nothing waits on a status change: there are no "hold expired" emails until phase 6.
Trade-off: a stored HELD row can stay HELD long after it ran out, so raw database counts
must use the same rule (`takenWhere`) or the API, never `status = 'HELD'` alone.
Revisit if: phase 6 sends "your hold expired" emails (then a scheduled job is needed).

## 036 — Confirming a hold before payments exist; free events skip the hold
Date: 2026-11-22
Options: (1) wait for Stripe (phase 5) before any booking can be confirmed
         (2) `POST /api/v1/bookings/:id/confirm` as a stand-in for "payment succeeded"
Chose: 2, plus: free events are CONFIRMED straight away (decision 008).
Why: phase 4 can be finished and tested end to end (hold → confirm → ticket), and phase 5
only has to replace what triggers the confirm (the Stripe webhook) without changing the
rules: same lock, same expiry check.
Trade-off: until phase 5, anyone can "pay" for a paid event by pressing Confirm. This is a
demo app with no real money, so that's acceptable, and it's stated in the UI.
Revisit if: phase 5 (Stripe) is built; this endpoint then goes away or becomes
organiser-only.
**Done (phase 5b, 23 Nov):** the endpoint is removed; only the signed Stripe webhook confirms a
booking (decisions 041, 042).

## 037 — Who can book, and how many seats
Date: 2026-11-22
Chose: any logged-in user (attendee or organiser) can book a published event that hasn't
started, 1 to 10 seats per booking, no limit on bookings per person.
Why: organisers go to other people's events too, and a per-person limit is a business
rule nobody has asked for yet. 10 seats stops one request from taking a whole event by
mistake.
Trade-off: one person could still hold many seats with several bookings (each held for 5
minutes); a scalper protection would need limits per user or per event.
Revisit if: abuse appears, or organisers ask for "max N tickets per person".

## 038 — Locking, measured: keep pessimistic (row lock)
Date: 2026-11-22
Options: (1) pessimistic: `SELECT ... FOR UPDATE` on the event row (decision 034)
         (2) optimistic: read a version without locking, save only if it's unchanged,
             retry with a short random wait on a conflict (`src/lab/optimistic-booking.ts`)
Measured (`npm run lab:locking`, 40 simultaneous 1-seat bookings, 3 rounds each, my laptop
→ Neon Frankfurt):
| Scenario | Pessimistic | Optimistic |
|---|---|---|
| Mostly sold out (10 seats) | ~2.5 s, 0 retries | ~1.9 s, 7 retries |
| Room for everyone (40 seats) | ~3.1 s, 0 retries | ~5.9 s, ~260 retries (6.5 per booking) |
Both were correct in every round: no overselling, no errors.
Chose: 1, keep the row lock.
Why:
- Optimistic only wins when most requests are refused early (they read "sold out" and stop,
  while with a lock even the refused ones queue). When many people succeed at once, each
  success invalidates everyone else's read, so retries snowball: nearly 2x slower and ~260
  wasted attempts for 40 bookings.
- A popular event going on sale is exactly "many successes at once".
- No retry limit to tune, and no "too busy, try again" (503) when retries run out.
Trade-off: refused requests wait in the lock queue too. The experiment used the event's
`updatedAt` as the version (no schema change); adopting optimistic for real would need an
integer `version` column.
Revisit if: measured on Render next to the database (lower latency changes the numbers), or
if one event's lock queue becomes the bottleneck.

Deadlocks: caused on purpose in `locking-lab.test.ts`: two transactions locking two events in
opposite order → Postgres cancels one with error 40P01 ("deadlock detected"). The booking API
can't deadlock this way because each booking locks exactly one event row; if a future feature
locks several (a basket), it must lock them in a fixed order (sorted ids), which the second
test shows avoids it.

## 039 — The booking flow: a page per booking, not only a dialog
Date: 2026-11-23
Options: (1) do everything in the dialog on the event page (hold, countdown, confirm)
         (2) the dialog only chooses seats; the hold lives on its own page `/bookings/[id]`
Chose: 2.
Why:
- A hold lasts 5 minutes: a refresh, the back button or a closed tab must not lose it.
  With its own URL the booking can always be found again (and "My tickets" links to it).
- The countdown starts from the server's time (`serverTime` in the response, decision
  008), so reopening the page shows the right time left, not a fresh 5:00.
- The confirmed booking is the ticket (decision 004), which needs a page anyway.
Details: the idempotency key is made when the dialog opens and reused for every try from
that dialog (decision 010). Dates on the booking page are formatted on the server only.
Trade-off: one more page and a navigation between choosing seats and confirming.
Revisit if: payments (phase 5) move confirmation to Stripe's checkout page.

## 040 — My tickets: every booking, newest first
Date: 2026-11-23
Options: (1) only confirmed bookings (the "real" tickets)
         (2) every booking with its status (held, confirmed, expired), newest first
Chose: 2, up to 50 (the API's limit), expired and cancelled ones dimmed.
Why:
- A running hold must be easy to find again (the countdown is still going), and an
  expired hold explains itself ("why don't I have a ticket?").
- Newest first matches what people look for: the thing they just booked.
- Everyone gets the "My tickets" link, because anyone can book (decision 037).
Trade-off: the list grows with every expired hold; it isn't grouped into upcoming and past
events yet, and there's no paging past 50.
Revisit if: people keep many bookings (then split upcoming/past and add cursor paging, like
the event list).

## 041 — Paying after the hold has run out
Date: 2026-11-22
Problem: a hold lasts 5 minutes (decision 008), but a Stripe Checkout Session must stay
open for at least 30 minutes. Someone can pay on Stripe's page after their seats were
released, maybe to someone else.
Options: (1) make the hold 30 minutes once checkout starts
         (2) keep 5 minutes; when a payment arrives late, check again under the event lock:
             seats still free → confirm, seats gone → refund automatically
         (3) keep 5 minutes and expire the Stripe session through the API when the hold ends
Chose: 2. The webhook takes the same event row lock as booking (decision 034), so it can't
race a new booking for the same seats. The refund is made after the transaction (never
hold a lock while waiting for Stripe), with the payment's id as the idempotency key.
Why:
- 1 blocks seats 6 times longer for people who may never pay, which hurts popular events
  exactly when it matters.
- 3 needs something to run when the hold ends: a timer or cron, which Render's free plan
  can't do reliably (decision 035). And it still races a payment already in flight.
- Most late payments are a few seconds late, with seats still free: confirming them is
  what the customer expects.
Also refunded: a second payment for a booking that is already paid (two Stripe tabs), and
a payment for an event that was cancelled or has started.
Trade-off: a customer can occasionally be charged and refunded (the refund takes days to
reach their account), and Stripe keeps its fee on a refunded payment.
Revisit if: refunds happen often (then show a clear warning when less than a minute of
the hold is left, or extend the hold once while on Stripe's page).

## 042 — Handling the same webhook more than once
Date: 2026-11-22
Stripe says an event can arrive more than once and in any order.
Options: (1) a table of handled event ids only
         (2) only conditional updates (change the booking only from the expected state)
         (3) both
Chose: 3. `StripeEvent` stores the id (`evt_...`) after the work succeeded, so a repeat is
skipped straight away. But two copies can arrive at the same moment, before either is
recorded, and different events can describe the same payment (`completed` and
`async_payment_succeeded`). So the booking also stores the payment's id: under the lock,
"this payment is already on the booking" means it's done.
Why: the event table is the fast path; the payment id under the lock is what is actually
safe. Breaking the payment-id check on purpose failed the "two copies at once" test even
though the event table was still there.
The id is recorded only after the work succeeds: if anything throws (e.g. the refund call
times out), we answer 500, Stripe retries with backoff, and the work runs again. Every
step is safe to repeat.
Trade-off: one more table that grows by one row per webhook (tiny; can be cleaned after
30 days, as Stripe stops retrying after 3).

## 043 — Calling Stripe: timeouts, retries and a swap-in point for tests
Date: 2026-11-22
Chose:
- Stripe client timeout 10 s (default 80 s) and 2 network retries (default 1). The user is
  waiting after pressing "Pay"; 80 s is longer than anyone waits. The SDK adds an
  idempotency key to retried POSTs, so a retry can't create a second session.
- Every network call to Stripe lives in one object (`stripeGateway` in `lib/stripe.ts`).
  Tests replace its functions, so the suite never calls Stripe and runs without keys.
  Signature checks are NOT replaced: tests sign webhooks with Stripe's own
  `generateTestHeaderString`, so the real verification runs.
Options for tests: (1) Jest module mocks (2) Stripe's test API over the network
(3) a small object to swap
Why 3: Jest module mocks with ESM need `unstable_mockModule` and dynamic imports in every
test file; real Stripe calls would make tests slow, flaky and need a secret in CI.
Trade-off: the fake returns only the fields we use, so a change in Stripe's response shape
wouldn't be caught by unit tests (the end-to-end check with Stripe's test mode covers that).

## 044 — After paying: one booking page that waits for the webhook
Date: 2026-11-23
Options: (1) separate /payment/success and /payment/failed pages
         (2) the booking page itself, with Stripe adding ?payment=success|cancelled
Chose: 2. The booking page already shows every state (held, confirmed, expired), so
"refunded", "cancelled" and "confirming" are just more states of the same thing.
Never trust the redirect: ?payment=success only means "the browser came back". Until the
API says the booking changed, the page shows "Payment received. Confirming your booking…"
and asks GET /bookings/:id every 2 s, up to 20 times, then shows a calm "taking longer"
message with a link to My tickets.
Options for waiting: polling (chosen), Server-Sent Events, WebSockets.
Why polling: it's one short wait per payment (Stripe usually delivers the webhook before
the redirect, so most people never see it), it needs nothing on the server, and Render's
free plan sleeps and drops long-lived connections. The next request is scheduled only
after the last answer (no overlapping requests), and the effect cleanup cancels both the
timer and the request when the page is left or hidden.
"Failed payment" has no page of its own: a declined card stays on Stripe's page (the user
can try another card), and a slow payment that fails just lets the hold run out.
Trade-off: up to 20 small requests per payment in the worst case.
Revisit if: something else needs live updates (e.g. a live seat counter in phase 7); then
SSE could serve both.

## 045 — Testing payments end to end without driving Stripe's page
Date: 2026-11-23
Options: (1) fill in Stripe's hosted checkout in Playwright
         (2) click "Pay", check we really reach checkout.stripe.com, then send the local API
             the same signed webhook Stripe sends (what `stripe listen` forwards)
         (3) mock the API's Stripe calls in end-to-end tests too
Chose: 2. The test reads STRIPE_WEBHOOK_SECRET from api/.env inside the test process and
signs the event itself (HMAC-SHA256 of "timestamp.body"). The API's real signature check
runs. Without a secret, the payment parts skip instead of failing.
Why: Stripe's page is someone else's UI, inside iframes, and can change at any time; tests
on it would be slow and flaky. Option 3 would stop testing the real checkout session.
I paid once by hand with the 4242 test card through `stripe listen` (23 Nov), and the real
webhook confirmed the booking, which covers what the test skips.
Trade-off: the e2e webhook payload only has the fields we read; if Stripe changed the event
shape, only the manual check would notice.

## 046 — Tickets: a signed JWT, checked against the database at the door
Date: 2026-11-23
Decision 023 chose a signed JWT for ticket QR codes. The details:
- **What's inside:** booking id (`sub`), reference, event id, seats, issuer `tixbook`,
  audience `ticket`, issued-at and expiry. No names or emails: anyone can decode a JWT
  without the secret (it's only base64).
- **Signing:** HS256 (HMAC-SHA256) with `TICKET_JWT_SECRET`, a different value locally and
  on Render, separate from everything else. Library: `jose`.
- **Expiry:** a day after the event ends, so an old ticket can't be reused.
- **Verifying:** only HS256 is accepted (no "alg: none" or algorithm switching), and the
  issuer and audience must match, so a token signed for another purpose with the same
  secret can't be used as a ticket.
- **The door check also asks the database** (`POST /api/v1/tickets/verify`, the event's
  organiser only): the booking must still be CONFIRMED.
Options for revocation: (1) trust the signature alone (works offline)
                         (2) signature, then the database (chosen)
                         (3) a list of revoked token ids
Why 2: a JWT can't be taken back. A ticket for a booking that was refunded afterwards
(decision 041) still has a valid signature. The signature check still matters: forged or
edited tickets are refused before any database work, and a scanner with no connection
could fall back to the signature alone.
Trade-off: the door check needs the API to be up. HS256 means the same secret signs and
verifies, so an offline scanner would need the secret; with public-key signing (ES256),
scanners could verify without being able to make tickets.
Revisit if: offline scanning is needed (switch to ES256 and give scanners the public key).

## 047 — The QR code is made on the server
Date: 2026-11-23
Options: (1) send the token to the browser and draw the QR there (e.g. qrcode.react)
         (2) make an SVG on the server and send it as an <img> data URL
Chose: 2. The booking page is already a Server Component that fetches the booking; it
fetches the token the same way and turns it into an SVG with `qrcode`. No QR library is
sent to the browser, and the image has alt text with the reference.
Details: error correction "M" (still scans with about 15% damaged, e.g. a cracked screen),
and a white background even in dark mode, because scanners need the contrast.
If the ticket can't be made (e.g. the secret is missing), the page still shows the booking
and its reference, which works at the door too.
Trade-off: the SVG is part of the page HTML (a few KB).

## 048 — Organiser dashboard: what organisers see, and how it's counted
Date: 2026-11-23
**What's shown:** per event: seats confirmed, seats on a running hold, seats left, revenue
(confirmed only, at each booking's saved price, decision 009), and every booking (reference,
attendee name, seats, total, status, time), newest first, up to 200.
**Attendees by name only.** Options: (1) name and email (2) name only (chosen)
Why: the organiser needs a name to welcome people and the reference/QR to check them in;
an email is personal data they don't need to run the event (data minimisation, UK GDPR).
Trade-off: an organiser can't contact attendees yet (e.g. "the venue changed"). If that's
needed, it should be a message sent BY the app (phase 6 emails), not a list of addresses.
**One counting rule.** The numbers come from the same `takenWhere` rule as "seats left", in
one grouped query for a whole list of events (no N+1). So confirmed + held + left always
equals the seat limit, and the dashboard can't disagree with the public page (a test
compares them).
**A test that passed for the wrong reason:** breaking the count (counting every HELD row,
even holds that ran out) passed all tests at first, because the dashboard saves EXPIRED
before counting. The My events list doesn't, so it would have shown run-out holds as held.
A new test with a hold still stored as HELD caught it.
Trade-off: the event page now runs two queries (summary and list); fine at this size.

## 049 — Email: Resend's HTTP API, in sandbox mode (no domain)
Date: 2026-11-23
Options: Resend, Mailgun, Postmark, SendGrid, Brevo (free plans checked in their docs on 23 Nov)
Chose: Resend, called with `fetch` over its HTTP API (no SDK, no SMTP).
Why:
- Biggest free plan of the ones I could check: 3,000 emails/month, 100/day, free forever.
  Mailgun is 100/day, Postmark 100/month, SendGrid is now a 60-day trial only.
- HTTP, not SMTP: Render's free plan blocks outgoing SMTP ports.
- `fetch` instead of the SDK: one request, and I control the timeout (10 s), the
  `Idempotency-Key` header (Resend remembers it for 24 hours, so a retry can't send twice)
  and how errors are sorted (retryable: timeout, network, 429 rate limit, 5xx; permanent:
  400/401/403/422, quota used up).
**Sandbox, because there's no domain:** Resend only sends to other people from a domain
you own (with SPF/DKIM records), and `vercel.app` isn't ours. Without one, it delivers only
to the Resend account's own address. I'm not spending money, so: `EMAIL_FROM` is
`onboarding@resend.dev`, and `EMAIL_SANDBOX_ALLOWLIST` lists who may get email (my address).
Anyone else is logged as `skipped: sandbox` and counts as done. Unset means nobody (so a
missing setting can't email real attendees); `*` means everyone, for when a domain exists.
**Rules:** email never fails or slows a booking (sent from a background job in 6b; no key
→ `skipped: disabled`). Emails link to My tickets: no QR code, no ticket JWT, no meeting
link, no secrets. Organiser text is HTML-escaped. Logs name an email by its idempotency
key, never by address.
Trade-off: real attendees get no email until there's a domain. The whole flow still runs and
is tested; only the last step is skipped.
Revisit if: real users arrive (phase 9): buy a domain, verify it, set the allowlist to `*`.
**Known limitation: click tracking (checked 23 Nov).** In the first real test email, the My
tickets link was rewritten to go through resend-clicks.com. We can't turn this off yet.
Resend's docs say tracking is a setting of each domain ("Open and click tracking is
disabled by default for all domains"), set in the dashboard or with `click_tracking` on the
Update Domain API, and that it needs a verified tracking subdomain. `POST /emails` has no
per-email option. The docs say nothing about the shared `resend.dev` sender, and we don't
own that domain, so there is nothing for us to configure. Only the HTML version's links are
rewritten ("Resend modifies each link in the body of the HTML email"). Resend also advises
"disabling open rates for transactional email".
Fix when we have a domain: verify it, and leave open and click tracking off (the default).
Sources: https://resend.com/docs/dashboard/domains/tracking ,
https://resend.com/docs/api-reference/domains/update-domain ,
https://resend.com/docs/api-reference/emails/send-email

## 050 — Background jobs: pg-boss (a queue in Postgres), not Redis
Date: 2026-11-23 (facts checked against the docs the same day)
Options: (1) pg-boss, in the Postgres we already have
         (2) BullMQ + Redis (Upstash free plan)
Chose: 1.
Why:
- The job can be saved in the same transaction as the booking: `send()` takes a `db`
  option ("you can use your own" adapter: `executeSql(text, values)`) [jobs]. So a
  confirmed booking always has its email job, and a rolled-back one never does.
- It has what phase 6 needs: `retryLimit`, `retryDelay` and `retryBackoff` ("exponential
  backoff retries based on retryDelay") [jobs]; a dead letter queue, set as the `deadLetter`
  option on `createQueue()` [queues]; delayed jobs with `startAfter` [jobs]; cron with
  `schedule()` [scheduling]; and `singletonKey`, one job per key [jobs].
- No new service, account or secret: its tables go in a schema named `pgboss` by
  default [constructor]. Needs Node 22.12+ and PostgreSQL 13+ [readme].
- Redis on Upstash's free plan has 500K commands per month [upstash-pricing], and
  Upstash's BullMQ page says "BullMQ accesses Redis regularly, even when there is no queue
  activity" [upstash-bullmq].
**Connections:** both of our DATABASE_URLs are direct connections, not Neon's pooler.
Neon's pooler is PgBouncer in transaction mode and doesn't support LISTEN/NOTIFY or
session-level advisory locks [neon-pooling]. pg-boss uses LISTEN/NOTIFY only if
`useListenNotify` is on (default false), and that doesn't work through PgBouncer in
transaction mode [constructor]. The only advisory lock its docs mention is
`pg_advisory_xact_lock`, which is transaction-scoped [backends]. So the pooler would
probably work too; direct is simply what we have.
Trade-off: workers poll the database, by default "1 job every 2 seconds" [workers]. Neon's
free plan has 100 CU-hours per project per month and scales to zero only after 5 minutes
of inactivity, which can't be changed on Free [neon-plans]. My reasoning (to be measured
in 6c): while the API is awake, polling every 2 s means Neon is never idle for 5 minutes.
Render's sleep and that budget must be planned together.
Revisit if: polling uses too much of Neon's budget, or Redis arrives anyway (phase 7).
Sources:
- [jobs] https://pgboss.io/api/jobs
- [queues] https://pgboss.io/api/queues
- [scheduling] https://pgboss.io/api/scheduling
- [constructor] https://pgboss.io/api/constructor
- [workers] https://pgboss.io/api/workers
- [backends] https://pgboss.io/database-backends
- [readme] https://github.com/timgit/pg-boss
- [neon-pooling] https://neon.com/docs/connect/connection-pooling
- [neon-plans] https://neon.com/docs/introduction/plans
- [upstash-pricing] https://upstash.com/pricing/redis
- [upstash-bullmq] https://upstash.com/docs/redis/integrations/bullmq

## 051 — How the confirmation email job runs
Date: 2026-11-23
**Saved with the booking.** The job (`{ bookingId }` only, no address or content) is
saved with `send(..., { db: fromPrisma(tx) })` inside the transaction that sets
CONFIRMED: the Stripe webhook (decision 041) and free bookings. Two webhook copies at
once still make one job, because only the copy that confirms under the row lock saves
one (tested).
**Built when it runs, not when it's queued.** The worker reads the booking fresh: if it
was refunded in between, nothing is sent.
**What a result means:**
- sent, or skipped on purpose (sandbox, no key, booking gone) → completed
- a retryable error (timeout, 5xx, rate limit, or the database) → failed; pg-boss retries
  5 times with exponential backoff from 30 s (about 15 minutes in all), then moves it to
  the dead letter queue `email.dead-letter`
- a permanent error (bad key, refused address) → straight to the dead letter queue:
  retrying the same request gets the same answer
- the stored output holds only the error name, never an address, key or Resend's text
**pg-boss starts before the API takes requests** (`index.ts`). A confirm needs the
queue, so if pg-boss can't start, the process exits and the deploy fails, instead of
running and failing bookings.
**Worker settings:** one job at a time, polling every 5 s (default 2 s; fewer queries,
and a few seconds' delay doesn't matter for an email), pool of 3 connections.
**Tests use their own schema** (`pgboss_test`), so a test's job can never be sent by
a local API's worker on the same dev database. The retry and dead letter tests run a
real worker on real queues with 1-2 s delays.
**Node:** pg-boss needs Node 22.12+, so `api/package.json` now has `engines.node`
`>=22.12.0 <25` (local is 22; Render's docs say services created since 21 Oct 2026
default to 24.22.1, and Render reads `engines` if nothing else sets the version).
Trade-off: a confirmed booking whose email fails 6 times stays in the dead letter queue
until someone redrives it; nobody is alerted yet (monitoring is phase 8). The pgboss
schema is created in the production database on the first deploy.
Revisit if: emails need to go out faster (lower polling), or job volume grows.

## 052 — Reminder emails, while Render sleeps
Date: 2026-11-23
**The job:** when a booking is confirmed, a reminder job is saved in the same transaction
as the confirmation job (decision 051), with `startAfter` = 24 hours before the event.
pg-boss doesn't give it to a worker before then. Booked less than 24 hours before the
event: no reminder (the confirmation is enough).
**Checked when it runs, days later:** the booking must still be CONFIRMED, the event
PUBLISHED and not started. If the organiser moved the event later, the job queues a new
reminder for the new time and finishes without sending. The idempotency key is
`event-reminder/<bookingId>/<start time>`, so a retry can't send twice, but a moved event
gets its own reminder. If the event moved earlier, the old job simply runs when it was
due (or at the next wake-up) and sends if the event hasn't started.
**Waking Render.** Render's free plan sleeps after 15 minutes and has no cron jobs
(decision 013), so nothing runs the worker at 3 a.m. Options:
(1) an external scheduler calling the API (GitHub Actions, cron-job.org)
(2) a paid Render plan or Render cron job (not free)
(3) send reminders lazily, when someone happens to use the site (unreliable)
Chose: 1, a GitHub Actions workflow (`.github/workflows/wake-api.yml`) that calls the
public `/health` every 3 hours, at minute 17. No secret: `/health` is public and does
nothing but wake the API; pg-boss starts with it and sends what's due. The workflow's
token has no permissions (`permissions: {}`).
Facts (GitHub docs, checked 23 Nov): standard runners are free for public repositories;
times are UTC; the shortest interval is 5 minutes; runs "can be delayed during periods of
high loads", and the start of every hour is busiest; in a public repository, scheduled
workflows are disabled after 60 days without repository activity.
**Cost (my estimate, to measure):** each wake keeps Render up about 15 minutes, and
pg-boss's polling keeps Neon awake that long plus Neon's 5 minutes before it sleeps:
about 20 minutes. 8 a day ≈ 80 hours a month ≈ 20 CU-hours at 0.25 CU, of the free
100. Every hour would be 3 times that.
Trade-off: a reminder arrives between about 21 and 24 hours before the event (later if
GitHub delays a run), not at exactly 24. If GitHub disables the schedule after 60 quiet
days, reminders stop until it's re-enabled.
Revisit if: exact timing matters, the Neon numbers are higher than estimated, or the API
moves to an always-on plan (then the schedule isn't needed).
Sources: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule ,
https://docs.github.com/en/billing/concepts/product-billing/github-actions

## 053 — A circuit breaker around the email provider
Date: 2026-11-24
Options: (1) retries only (pg-boss already retries each job with backoff)
         (2) a library (e.g. opossum)
         (3) a small breaker of my own (`lib/circuit-breaker.ts`, ~100 lines)
Chose: 3.
Why: retries handle one failed request, not a provider that is down. With Resend down,
every job would still wait for its 10 s timeout, again on every retry. The breaker
opens after **5 retryable failures in a row** (timeouts, network errors, 5xx, rate
limits) and then fails every send at once for **60 s**, without calling Resend. Then one
trial request (half-open): success closes it, failure opens it for another 60 s. Only
one trial at a time.
- A fast failure while open is a **retryable** EmailSendError, so pg-boss retries the job
  later; no email is lost, it just waits.
- Errors where Resend answered (bad address, bad key) don't count: the provider is up.
- Sandbox skips never reach it.
- One breaker per process, shared by both email workers (same provider).
- State changes are logged (`[email] circuit closed -> open`), never with addresses.
- Own code rather than a library: it's small, fully tested with a fake clock, and the
  point of this project is to understand it. At a company I'd use a maintained library.
Trade-off: the state lives in memory, so a restart (or Render waking up) starts closed,
and two API instances would each have their own breaker. Fine with one instance.
Revisit if: the API runs more than one instance, or other providers need the same
protection.

## 054 — Node version on Render: NODE_VERSION, not "engines"
Date: 2026-11-24
**Fact:** the Node version on Render is set by the `NODE_VERSION` environment variable in
the Render dashboard (currently `22.23.5`). Render's docs list the ways to set it in order
of precedence: `NODE_VERSION` first, then `.node-version`, then `.nvmrc`, then `engines`
in `package.json` (https://render.com/docs/node-version).
**So:** `"engines": { "node": ">=22.12.0 <25" }` in `api/package.json` only **declares**
the range the code supports (pg-boss needs 22.12+). It doesn't choose the version on
Render while `NODE_VERSION` is set. Decision 051 said Render reads `engines` "if nothing
else sets the version"; that's true, but here something else does.
**To change the version:** change `NODE_VERSION` in Render (keep it inside the declared
range), and keep local Node in the same range.
Trade-off: the version is set in two places (Render and the repo) that can disagree.
Revisit if: we move to Docker (phase 8), where the image pins the version.

## 055 — Door check-in: one conditional update, and every scan answer is 200
Date: 2026-11-24
**Recording a check-in.** `Booking.checkedInAt` (nullable; null = not in yet), set by
`POST /api/v1/tickets/verify { eventId, code }`.
Options for "two scanners scan the same ticket at once":
(1) read the booking, then write `checkedInAt` (two steps)
(2) a transaction with `SELECT ... FOR UPDATE`, then the write (like bookings, decision 034)
(3) one conditional UPDATE: `SET checkedInAt = now WHERE id = … AND status = 'CONFIRMED'
    AND checkedInAt IS NULL`, then look at how many rows changed (chosen)
(4) a separate CheckIn table with a unique booking id (the second insert fails)
Why 3: Postgres locks the row while one UPDATE changes it. A second UPDATE of the same
row waits, then checks its WHERE again on the new row, finds `checkedInAt` set and
changes nothing. So "1 row changed" = this scanner won, "0" = already used (or no
longer confirmed). One statement, no transaction to manage, no raw SQL (Prisma's
`updateMany` returns the count). Option 1 is the bug: proven by a test that scans the
same ticket 10 times at once (exactly 1 valid, 9 already used). With the
`checkedInAt IS NULL` condition removed, 9–10 of the 10 scans said "valid".
Option 2 also works but needs a transaction for something one statement can do. Option 4
keeps a history (who scanned, undo), which nobody asked for yet.
**The test first passed with the bug in.** The first scan spent ~200 ms opening a database
connection and finished alone; the other nine then read a checked-in row. A warm-up
(10 harmless scans to open the connections) makes the 10 real scans overlap.
**Answers.** Every scan that reached a decision is `200 { result }`: `valid`,
`already_used` (with `checkedInAt`), `no_longer_valid` (refunded, cancelled, expired, or
held = never paid), `wrong_event`, `invalid` (bad or expired ticket). "No entry" is a
normal answer at the door, not a broken request. 4xx stays for real request problems:
400 no code, 401/403 not an organiser, 404 not your event (decision 032).
This changes decision 046's endpoint (it said 422/409); the only callers were tests.
**The event id** comes from the scanner page, checked with `findOwnEvent` (now in
`lib/own-event.ts`, shared). A ticket's signed event id must match it → else
`wrong_event`, without a database query.
**Reference instead of the QR code.** The paste box also takes the booking reference
(`TIX-…`, any case), because it's on the booking page and in the email (decision 047).
A reference isn't signed, but it's random (32^8 ≈ 10^12 codes) and only the attendee has
it. Another organiser's reference gives the same `invalid` as an unknown one.
Trade-off: no undo (a ticket scanned by mistake stays used), and one booking is one
check-in, not one per seat (decision 004). Guessing references isn't rate-limited yet
(phase 7).
Revisit if: organisers need undo or per-seat entry (then option 4).

## 056 — Camera scanning: `barcode-detector` (BarcodeDetector API + ZXing WebAssembly)
Date: 2026-11-24
Options (npm, checked 24 Nov 2026):
- the browser's own `BarcodeDetector`: MDN marks it "Limited availability" (not Baseline:
  missing from some widely used browsers) and HTTPS only, so not enough alone
- `html5-qrcode` (Apache-2.0): last release April 2023
- `qr-scanner` (MIT): last release November 2022
- `jsQR` (Apache-2.0): pure JavaScript, last release April 2021
- `@zxing/browser` (MIT): still 0.x (0.2.1, July 2026), a JavaScript port of ZXing
- `barcode-detector` (MIT, v3.2.4, released 15 Nov 2026): the standard BarcodeDetector API,
  implemented with ZXing-C++ compiled to WebAssembly (`zxing-wasm`, MIT; ZXing-C++
  itself is Apache-2.0) (chosen)
Why: maintained (a release this month), permissive licences, and it's the web standard's
API (`new BarcodeDetector({ formats: ["qr_code"] }).detect(video)`), so the code would
stay the same if every browser had it built in. Used as a **ponyfill**
(`barcode-detector/ponyfill`: no change to the global object), the same engine in every
browser.
**Loaded only when needed:** `lib/qr-detector.ts` imports it with `import()` when the
organiser presses "Scan with camera", so the code and the ~950 KB `.wasm` file never load
for anyone else.
**The paste-in box always works:** cameras need HTTPS and permission, and some devices
have none. USB QR scanners act as keyboards (type the code, press Enter), so they work
with the box too.
**The camera stops** when the page is left or hidden (Next.js keeps hidden pages with
`<Activity>`): a hidden page must not keep filming. A test hides the page and checks.
Trade-off: the `.wasm` file is fetched from jsDelivr (the library's default, pinned to
`zxing-wasm@3.1.7`), a third-party server; the organiser's browser asks it for the file.
Revisit if: we add a Content Security Policy (phase 8): then serve the file ourselves with
`prepareZXingModule({ overrides: { locateFile } })`.

## 057 — Ticket QR at the door: draw it bigger first, shrink the token later (maybe)
Date: 2026-11-24
Problem (#71): in a real-phone test the scanner only read the ticket QR after it was zoomed
on the screen. At a door, the attendee shows it on their phone and won't zoom.
Measured on `main` (959f4cd):
- Ticket JWT: **315 characters** (header + `ref`, `evt`, `sub`, `seats`, `iss`, `aud`,
  `iat`, `exp` + HS256 signature)
- QR: **version 13 = 69 × 69 modules**, error correction M, 2-module margin
- Drawn in a fixed 192 px box with 8 px padding: **176 px of code = ~2.4 CSS px per module**,
  on every screen. On a phone that's about 27 mm wide.
Cause: mostly the **size it was drawn at**. Version 13 is dense but normal for scanners;
2.4 px per module on a small phone screen isn't. The token makes it worse (see options).
Chose now (no API change):
- The QR fills the ticket card: **292 px on a 390 px phone, 384 px on a laptop**, and a
  **"Show full screen" button: 358 px on a 390 px phone** (measured in Playwright).
  That's 3.8 / 5.0 / 4.6 px per module instead of 2.4 (the code about 1.9× wider and 3.7× the area
  in full screen).
- A **4-module quiet zone** inside the SVG (what the QR standard asks for), instead of a
  2-module one plus CSS padding: it scales with the code.
- Pure black on white, white even when the page around it isn't.
- **Error correction stays M.** L would make each module only ~12% bigger (version 11);
  drawing it bigger gained far more, and M still reads with ~15% of the code hidden by a
  crack or a glare spot. Q and H would make it denser (versions 16 and 19).
- Full screen is our `Modal` with a `fullScreen` option, not the browser's Fullscreen API:
  iPhone Safari doesn't support the Fullscreen API on normal elements (as far as I know; not
  checked on a device), and the native `<dialog>` already gives focus trap, Escape and focus
  return.
Options to make the QR less dense (not done; measured with the same library, error
correction M):
| Option | Token | QR | Security trade-off |
|---|---|---|---|
| Today's JWT | 315 chars | v13, 69×69 | — |
| A. Minimal JWT: only `sub`, `aud`, `exp` | 169 chars | v9, 53×53 | Same HS256 signature and checks. Lose: wrong-event answer without a query (the booking row has `eventId` anyway) and the signed `seats` cross-check (the row is the truth). |
| B. Compact signed string `t1.<bookingId>.<exp>.<HMAC-SHA256>` (base64url) | 76 chars | v5, 37×37 | Our own format instead of a standard one: we must write and test the parsing and use a constant-time compare ourselves. Full 256-bit HMAC kept (never truncate it). |
| C. Same as B in uppercase base32 (QR "alphanumeric" mode) | 90 chars | v4, 33×33 | As B. Longer text but fewer modules, because alphanumeric mode uses 5.5 bits a character instead of 8. |
| D. Only the booking reference (`TIX-XXXXXXXX`) | 12 chars | v1, 21×21 | No signature at all: a guessable-in-theory 40-bit code, checked only in the database (rate limiting matters more). Doesn't meet "don't weaken signature checking". |
None of the options puts personal data in the code; all of them stay bearer tokens (whoever
holds the QR gets in once; check-in stops a second use).
Recommendation if the phone re-test still struggles: **A**. It keeps the standard JWT,
`jose` and every existing check, and goes from version 13 to 9. Tokens are signed fresh on
each page view, so the switch is easy, but the verifier should accept both shapes for a
while (old screenshots of tickets).
Trade-off of what we chose: nothing changes on the API, but the code is still dense; on
very old or low-resolution scanner cameras the full-screen view may be needed.
Revisit if: the re-test on a phone fails at arm's length, or the scanner needs to read from
printed tickets.

## 058 — Scanner camera: ask for 1920 × 1080 as an "ideal", never a minimum
Date: 2026-11-24
Problem (#73): the scanner asked only for the back camera, so the browser chose the size.
In Chromium (its fake test camera) that was **640 × 480**. A dense ticket QR (decision
057: version 13, 69 × 69) needs a few camera pixels per square.
Options (MDN getUserMedia / MediaTrackConstraints pages, read 24 Nov 2026):
- `width: { min: 1920 }` or `exact`: guaranteed quality, but these are **required**: a
  camera that can't do it makes getUserMedia fail with `OverconstrainedError`, and the
  scanner wouldn't open at all.
- `width: { ideal: 1920 }, height: { ideal: 1080 }` (chosen): a **preference**. The browser
  picks the closest size the camera has, and the camera always opens.
- 1280 × 720 ideal: lighter for the detector, but about 3 camera pixels per square when the
  QR fills a third of the picture, against about 4.7 at 1080p.
Measured in Chromium with its fake camera (`--use-fake-device-for-media-stream`):
facingMode only → 640 × 480; ideal 1920 × 1080 → 1920 × 1080; `min` width 8000 →
OverconstrainedError; `ideal` width 8000 → still opens (3840 × 2160).
Kept: `facingMode: "environment"` stays a preference too (a laptop with only a front camera
still works), the detector still loads only when the camera starts, and the camera still
stops when the page is hidden.
How we see what we got: `track.getSettings()` gives the real size. In development the
scanner logs "asked for 1920 × 1080 (ideal), got W × H"; production builds don't log.
Trade-off: a 1080p frame is about 7× the pixels of 640 × 480 for the WebAssembly detector to
check every 300 ms; on an old phone that may be slower or warmer. Not measured on a device.
Not sure: whether phones in portrait give 1080 × 1920 instead (MDN doesn't say); either way
the long side is about 1920, which is what matters for squares per pixel.
Revisit if: scanning feels slow on a phone (try 1280 × 720 ideal), or the re-test still
needs the QR very close to the camera.

## 059 — Scanner on a phone: camera and result in one panel, scrolled into view
Date: 2026-11-25
Problem (#75): on a phone the camera opened below the paste-in form. Measured in Playwright
at 390 × 844: camera view at 611–953 px (68% on screen), result after a scan at
985–1113 px (off screen).
Options:
- Put the camera first on the page: no scrolling, but the paste-in box (the fallback that
  always works, and what USB scanners type into) moves down for everyone.
- Keep the layout, only scroll the video into view: the result was in the other grid
  column (on desktop) or after it, so it could still end up off screen.
- (chosen) One **camera panel** holding the camera button, the video and the result, in
  that order; when the camera starts, `scrollIntoView({ block: "start" })` on the panel.
  The form stays first. On a laptop: form left, camera panel and result right.
Scrolling: `behavior: "smooth"`, or `"auto"` (an instant jump) when the user has
`prefers-reduced-motion: reduce`.
Focus: not moved. The "Scan with camera" and "Stop camera" buttons are the same element
(React reuses it, only the label changes), so focus stays on it: a keyboard user can stop
the camera straight away, and a screen reader isn't sent anywhere. The result keeps its one
live region (`role="status"`), which is always in the page.
After: button 268–318, camera 334–676, result 692–820 px, all on an 844 px screen.
Testing a real camera scan: Chromium's fake camera plays a Y4M video file
(`--use-file-for-fake-video-capture`), which the test writes from the ticket's QR code
(`e2e/fake-camera.ts`). So the e2e test goes getUserMedia → video → detector → API.
Trade-off: on a laptop the page jumps a little when the camera starts. The result card is
only ~24 px from the bottom of an 844 px screen: a longer message (e.g. a long error) or a
smaller phone could push it partly off screen.
Revisit if: a phone shorter than ~740 px clips the result (then make the video smaller on
short screens, e.g. `max-h-[50dvh]`).
**Update (1 Dec, #96): the result's space is reserved while the camera is on.** CI's e2e
showed the result at 719–847 on an 844 px screen (3 px off). The page is scrolled to the
bottom when the camera starts; then "Starting the camera…" (28 px) disappears and the
browser pulls the scroll back 28 px; the result is added later, below the fold. Locally it
passed because Chromium's scroll anchoring scrolled forward again; Safari has no scroll
anchoring, so an iPhone gets the failing layout. Options: (1) scroll the result into view
when it arrives (moves the page on every scan); (2) **reserve the result's space**
(`min-h-38`, 152 px) whenever the camera isn't off, so the scroll already includes it;
(3) loosen the test (hides it). Chose (2). 152 px is the tallest result, "Already used"
(3 lines of detail), measured with the real fonts at phone width: turning someone away
matters most at the door, so the reserve fits it, not just "Valid" (128 px). Now the result
area is at 567–719 on 390 × 844, the page doesn't grow when a result appears, and the
camera, button and result fit down to ~590 px of visible height (room for browser bars).
Trade-off: an empty 152 px space under the camera until the first scan; a request error
or a future longer text could still be taller. The phone e2e now runs with scroll anchoring
off and reduced motion, so it checks what an iPhone shows instead of winning a race.

## 060 — Phase 7: measure before caching
Date: 2026-11-25
Before adding a cache, I measured the public event endpoints with a script that only sends
GETs (`npm run lab:latency -- <base URL>`, `api/src/lab/latency-bench.ts`): 5 warm-up
requests, then 40 one after another on one kept-alive connection, per endpoint. `/health`
does no database work, so it shows the network round trip; "endpoint − /health" is roughly
the API's own time.
**Production, from my laptop in London (3 runs, 25 Nov, before caching), ms:**

| Endpoint | min | median | p90 |
|---|---|---|---|
| `/health` | 41–46 | 80–133 | 133–205 |
| `/api/v1/events` | 48–52 | 89–111 | 134–179 |
| `/api/v1/events?q=a` | 51–61 | 103–135 | 140–212 |
| `/api/v1/events/:id` | 47–52 | 73–146 | 115–419 |

**Local API (laptop → Neon Frankfurt), median ms:** `/health` 1, list 40–41, search 40,
event 38–39. Each endpoint makes 2 queries, about 19 ms each over the internet.
What this says: on Render (same region as Neon) the API's own work is only a few ms; the
network to my laptop and its noise (medians moving 50 ms between runs) are most of the
time. One request in the first run got a 502 from Render's proxy; the script now counts
failures instead of stopping.
The honest expectation: caching should clearly help locally (one query fewer), but on
production the gain may be a few ms or none, because a cache hit costs Redis round trips
too. To compare after the PR: the same script, from the same place, a few runs.
Trade-off: measuring from my laptop measures my Wi-Fi as much as the API. Timing inside the
API (e.g. a `Server-Timing` header) would be more precise; not added, to keep this PR small.

## 061 — Redis client: `@upstash/redis` (HTTP), not a TCP client
Date: 2026-11-25 (Upstash pricing page and the SDK's own docs and types, read the same day)
Options: (1) `@upstash/redis`, Upstash's client over HTTPS (REST)
         (2) `ioredis` / `node-redis` over TCP (TLS, `rediss://`), which Upstash also offers
Facts (https://upstash.com/pricing/redis, re-read 26 Nov): Free has 10,000 commands a
second, 10 GB bandwidth a month, 250 MB data (one table cell on the same page says 256MB),
and "A free account can have 1 database". The pricing FAQ says per-command pricing "applies
to your REST calls too", and AUTH, PING, HELLO and similar are "not charged". It does not
say how pipelines or Lua scripts are counted, or what happens when a free database goes
over a limit.
**Monthly commands: the sources disagree.** The pricing page's Free card says "Monthly
Commands 500K" and its FAQ says "Free tier includes 250MB data size and 500K commands per
month" (both still there on 26 Nov). The Upstash dashboard for our free database shows
10,000 commands a second, 250 MB and 10 GB bandwidth, and **no** monthly command limit.
I can't tell which is current, so I plan as if 500K a month applies (the stricter one) and
will check the usage numbers in the dashboard.
Chose: 1.
Why:
- No connection to manage. Render's free plan sleeps and wakes; a TCP client must reconnect
  each time, and while disconnected ioredis queues commands by default, so a request can
  hang instead of failing. Each HTTP call stands alone and can simply time out.
- Node's fetch keeps the HTTPS connection alive between calls, so per-command latency
  should be close to TCP for us (my reasoning, not measured).
- Settings (from the SDK's types in `node_modules`): its default is **5 retries** with
  `Math.exp(retryCount) * 50` ms waits, about 12 s in all. Too slow for a cache in front of
  a page, so `retry: false` and a **500 ms timeout** per request
  (`signal: () => AbortSignal.timeout(500)`). `automaticDeserialization: false` (we store
  strings), `enableTelemetry: false` (don't send SDK and platform details).
- The existing circuit breaker (decision 053) wraps it: 3 failures in a row → Redis isn't
  called for 30 s, so an outage doesn't cost every request 500 ms.
- Version 1.41.0 (2 Nov). 1.41.1 came out the day before I installed it; I took the older
  one on purpose, so a brand-new release has had time to be checked by others.
Env variables (Upstash's own names, also what `Redis.fromEnv()` reads):
`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Without them the API uses the
in-memory store, so a fresh clone still runs. Tests always use memory, even with keys set.
**One database for dev and production** (the free plan allows one): every key starts with
`tixbook:<8 hex>:`, a hash of the database host. The dev API and the live API can never read
each other's cache or counters, with no setting that could be forgotten.
Trade-off: an HTTP request per call (pipelines help); dev traffic uses the same budget as
production; and a dev mistake could touch production keys (we never use FLUSHDB or KEYS).
A paid plan or a second provider would separate them.
Revisit if: we need pub/sub or blocking commands (TCP only), or measured latency is poor.

## 062 — How many Redis commands we'll use
Date: 2026-11-25 (an estimate, to check in Upstash's console after a month)
Commands per request, from the code (each command in a pipeline counted, to be safe):
- event list or event page: hit 2 (read the version, read the entry), miss 3 (+ save);
  searches 0 (not cached)
- create or edit an event: 2 (INCR + PEXPIREAT the version)
- a request on a limited route: 2 (INCR + PEXPIREAT); login also reads the account wait
  (1), then on success clears it (1), on failure counts it (2, +1 from the 5th failure)
Generous traffic for this project (portfolio, plus the phase 9 sessions), per day: 300 event
reads (≈ 700 commands), 30 logins (≈ 120), 20 seat holds (40), 5 sign-ups (10), a door with
50 scans (100). About **1,000 a day ≈ 30K a month**: ~6% of 500K, if the monthly limit on
the pricing page applies (decision 061: the dashboard doesn't show one). Either way it's
far below 10,000 a second.
The 3-hourly wake-up (decision 052) costs **0**: `/health` never touches Redis, and an HTTP
client has no connection to open or keep alive (a TCP client's AUTH and PING aren't charged
either). pg-boss stays on Postgres.
What could use it up: load tests (500 simulated users × 10 reads ≈ 10K per run, phase 9),
local e2e runs with real keys (~500 per run), and a flood of requests on limited routes
(2 each). If the budget ran out, Redis calls would fail and the app falls back (decision
063: Postgres; decision 064: in-memory limits), so it gets slower, it doesn't stop.
Revisit if: the dashboard shows more than ~250K in a month, or Upstash confirms which
monthly limit applies to Free.

## 063 — What the event cache holds: event rows, never seats left
Date: 2026-11-25
**The problem:** event pages show "seats left". It changes with every booking, but also on
its own: a 5-minute hold that runs out frees its seats without any write (lazy expiry,
decision 035). There is nothing to hook an invalidation into.
Options for seats left:
(1) cache the whole answer for a short time → after a booking or an expired hold, the page
    is wrong for up to the TTL
(2) cache everything, invalidate on every booking change, and cut the TTL to the next
    hold's end → many places to remember (hold, confirm, late payment, refund, expiry); one
    missed is a wrong number. And a slow request can write an old count back after an
    invalidation (see below)
(3) (chosen) cache only the event rows; add seats left from Postgres on every request
**So users never see a cached seat number**: seats left is as fresh as without a cache. It
is still only a snapshot: booking re-counts under the row lock (decision 034) and never
reads the cache. A test fills the cache with a fake 100-seat copy of a 1-seat event: booking
2 seats is still refused (409).
What's cached: `GET /events` without a search (category, format, limit, cursor), and
`GET /events/:id` for published events, 30 s TTL. Not cached: searches (every typed word is
a new key, rarely asked again), "not found" (random ids would fill Redis), and anything an
organiser or attendee sees about their own events or bookings.
**Invalidation: a version number in every key** (`events:v<N>:...`). Creating or editing an
event (any PATCH: title, time, publish, back to draft) adds 1 to N after the save, so all
older keys are never read again and expire by themselves. One command invalidates every list
variant and every event page.
- After the save, not before: invalidating first lets a request in between cache the old row.
- The version is read before the database. A request that loaded the old row while an
  organiser was saving stores it under the old version, which nobody reads: this "stale set"
  race can't put an old copy back.
**Things that change a page without an event write:** seats (never cached) and time. A
cached list can be up to 30 s old, so events that have started since are dropped on the way
out (the page may then have one fewer event; the cursor is still right). The seed script
writes to the dev database directly; its old entries expire within 30 s.
**Redis down:** a miss (Postgres answers). If the invalidation fails, old copies stay until
their 30 s TTL (logged).
Trade-off: every page still runs the seats query, so the cache saves one query of two, and
the gain on production may be small (decision 060). Two Redis calls per hit (version + entry).
Revisit if: seats can be cached with a guaranteed update (e.g. a counter row per event
updated in the booking transaction), or a hit should be one call (keep the version in memory
for a second).
**Update (30 Nov 2026, decision 072):** the same rule now covers Vercel's CDN too. The list,
search and event page carry seats left, so the API sends `private, no-store` on them: no
shared cache keeps a copy, and seats left is never cached anywhere.

## 064 — Rate limits per IP, and what happens when Redis is down
Date: 2026-11-25
**Limits (per IP, fixed window):** login 10 a minute, sign-up 10 an hour, seat holds 30 a
minute, ticket checks at the door 120 a minute (2 a second, for a busy door). Over the limit:
`429` with `Retry-After` (seconds until the window ends) and "Too many attempts. Please wait
N seconds and try again." The web app already shows the API's message.
OWASP gives no numbers; it says IP blocking "should not be used as the sole or primary
defense", because attackers spread requests over many IPs, and IP blocks should be
temporary. So these are a first layer; login also has a per-account limit (decision 065).
The numbers leave room for a shared IP (an office, a venue's Wi-Fi).
**Fixed window:** one counter per window (`...:<window number>`), INCR + PEXPIREAT in one
pipeline, so the key always expires at the window's end, whatever order they run in.
Trade-off: up to 2× the limit just around a window boundary. A sliding window is smoother
but needs more commands.
IPs and emails are SHA-256 hashed in keys: Redis is another company's server.
**Which IP:** browser requests arrive Vercel → Render's proxy → Express. Express's
`trust proxy` (a number of hops, from `TRUST_PROXY_HOPS`) decides which `X-Forwarded-For`
entry becomes `req.ip`. Vercel's docs say it overwrites `X-Forwarded-For` to prevent
spoofing and forwards the visitor's IP to an external rewrite; Render's docs don't say what
its proxy adds. So the number isn't known yet. The API logs, for its first 5 requests after
starting, how many entries `X-Forwarded-For` has and whether the request came via Vercel
(counts and yes/no only, no addresses). The value is set from that log. Until it's set, all
visitors share one count per route.
Known gap: anyone can call the Render URL directly with their own `X-Forwarded-For`, so the
per-IP limits can be dodged that way. The per-account login limit doesn't depend on the IP.
Fix later: Vercel's recommended secret header on the rewrite, checked by the API (needs a
Vercel and a Render setting).
**Local requests aren't limited** when the TCP connection itself comes from loopback
(127.0.0.1 / ::1): the API's tests, local e2e runs, local development. It's the socket
address, not a header, so it can't be faked from outside. On Render, requests come from
Render's proxy; the startup log shows `loopback=` to confirm it.
**Redis down: neither fail-open nor fail-closed.**
- Fail open (no limits while Redis is down): anyone who can make Redis fail, waits for an
  outage, or uses up the monthly commands gets unlimited password guesses.
- Fail closed (refuse everything): Redis being down would stop everyone logging in or
  booking, because of a feature that exists to protect them.
- (chosen) **Fall back to in-memory counters** in the process: the limits keep working, per
  process and reset on restart. With one Render instance that's nearly as good; with several,
  each would keep its own count (limit × instances). Memory is capped at 10,000 keys (expired
  first, then the oldest) so a flood can't fill it.
Revisit if: the API runs more than one instance, or the origin secret header is added.

## 065 — Login: a growing wait per account, never a permanent lockout
Date: 2026-11-25 (OWASP Authentication, Credential Stuffing and DoS cheat sheets, NIST SP
800-63B rev 4, read the same day)
**Rule:** for each email, after **5 failed logins** each next attempt must wait **30 s, then
1, 2, 4, 8 minutes, at most 15**. During the wait the answer is 429 even for the right
password, and the password isn't checked. A correct password clears the count. Failures are
forgotten 24 hours after the last one.
- Per account, not per IP: OWASP says the failed-login counter should belong to the account,
  so guesses from many IPs still add up. (The IP limit stops one machine trying many accounts.)
- **Same answer for unknown emails:** the count is kept for any email, existing or not, and
  the 429 message is the same as the IP limit's. OWASP says to answer the same way whether or
  not the account is locked, so a 429 doesn't confirm an account exists.
- **No permanent lockout:** OWASP's DoS cheat sheet lists user lockout as a way attackers
  cause denial of service: anyone who knows your email could lock you out for good, and we
  have no "unlock me" email or admin page. A capped wait still makes guessing slow: after the
  first few, about 4 guesses an hour, ~100 a day. NIST says no more than 100 failed attempts
  in a row before disabling the authenticator; we never disable, so in theory slow guessing
  can go on for weeks. Argon2 (decision 024) and the IP limits slow it further.
- Keys: `login-fail:<hash of email>` (the count, 24 h) and `login-wait:<hash>` (exists while
  waiting; its TTL is the Retry-After).
Known gap: wrong guesses sent at exactly the same moment all pass the check before any is
counted, so a burst can get a few extra tries. Making it exact needs a Lua script (one atomic
step); I left it, since the per-IP limit caps bursts from one machine.
Trade-off: an attacker can keep someone waiting up to 15 minutes at a time (never longer, and
the owner's correct login clears it). Google login isn't affected.
Revisit if: we add a password-reset email (then a stronger lock with an unlock link is
possible), or MFA (OWASP's strongest defence against these attacks).

## 066 — Missing "[proxy]" lines: an observability gap, cause not found in code
Date: 2026-11-26 (issue #79)
**What happened:** commit 9038a2e went Live on Render at 06:00:04 UTC and logged "API running"
and the `[redis]` line. At least 6 `GET /api/v1/events?limit=1` returned 200 after that
(06:05:38–39 and 06:22:01–11 UTC, through Vercel and straight to Render), but Render Logs
showed no `[proxy]` line and no restart.
**Checked, and not the cause:** the Vercel rewrite keeps `/api` (`/api/:path*` →
`${API_URL}/api/:path*`); the logger was the first middleware, mounted on `/api`; no
`NODE_ENV` guard; the counter only went down when it logged; nothing replaces `console`. The
answers really came from Express (`x-powered-by: Express`, `cf-cache-status: DYNAMIC`,
`x-vercel-cache: MISS`). A fresh build run with `NODE_ENV=production`, stdout piped to a file,
printed the lines. So the cause is **not found**; this is not recorded as a fixed bug.
**Also unexplained:** Render did not sleep between 06:05:39 and 06:22:01 (over 15 minutes),
and the wake-api workflow didn't run in that window (its last run was 25 Nov 23:36 GMT).
What kept it awake is not known.
**Options:**
(1) leave the log as it was and look again (the same silence can mean two things)
(2) guess a cause and change the code to "fix" it (no evidence for any guess)
(3) (chosen) **make the silence readable:** right after "API running", print
`[proxy] log armed for 5 /api requests`; after the 5 lines, print one
`[proxy] limit reached, no more lines until restart` (at most once per process, so logs don't
fill up). The logger moved to `lib/proxy-log.ts`, with the log function passed in, so tests can
count lines.
How to read the next deploy: no "armed" line → this code isn't what's running; "armed" but no
`[proxy] x-forwarded-for` line after a request → that request didn't reach this process's
`/api` middleware; the lines appear → the first time was a one-off, still unexplained.
Trade-off: one more log line per start, and one after the 5th request. No behaviour change.
`TRUST_PROXY_HOPS` is still chosen from the lines, not from this decision.
Revisit if: the lines still don't appear after this deploy, or once `TRUST_PROXY_HOPS` is set
(then the log can be removed).
**Update (26 Nov, after #80):** the lines did appear after the 9543164 deploy (07:04 UTC):
through Vercel `entries=4`, direct `entries=3`, and `loopback=true` on every request. Why
they were missing the first time is still not known.
**Closed (30 Nov, #93):** `TRUST_PROXY_HOPS=3` was set from these lines (067), so the log
and the "armed" line were removed (`lib/proxy-log.ts` and its test).

## 067 — Correcting 064: loopback is exempt from rate limits only when asked for
Date: 2026-11-26 (issue #81)
**What 064 got wrong:** it said "on Render, requests come from Render's proxy", so the
loopback exemption couldn't apply there. The `[proxy]` log (decision 066) shows
`loopback=true` on **every** request on Render: Render's proxy connects to Express from
inside the same machine. Because the exemption was on by default, every production request
skipped every limit from #78 until this fix: the per-IP limits (login, sign-up, holds, ticket
checks) and the per-account login wait (065).
**Options:**
(1) keep the exemption on by default and switch it off on Render with an env var: one
forgotten setting and production has no limits again, with nothing to show it
(2) exempt only when `NODE_ENV` isn't "production": depends on Render setting `NODE_ENV`,
which I haven't checked, and mixes two meanings in one variable
(3) (chosen) **opt-in:** exempt only when `RATE_LIMIT_EXEMPT_LOOPBACK` is exactly `true`
(spaces trimmed). Local `api/.env` sets it; the tests set it in `jest.setup-env.js`, so they
don't depend on local settings; Render doesn't have it.
Why: a forgotten setting now fails safe (limits on). The cost of forgetting it locally is a 429
during development, which shows at once; the cost of the old way was no limits in
production, which showed nowhere.
Trade-off: one more line in local `.env`; anything that runs the API on this machine without
it (a fresh clone) gets the real limits.
**Which IP, proven (26 Nov, after a restart at 07:34:10 UTC with `TRUST_PROXY_HOPS=3`):**
two `GET /api/v1/events?limit=1` with a made-up `X-Forwarded-For: 203.0.113.9`.
- Direct to Render: `entries=4 via-vercel=false trust-proxy=3` (3 without the made-up
  header). Render **keeps** the client's header and appends: `[made-up, client, hop, hop]`.
  With n=3, `req.ip` = `XFF[length − 3]` = the real client, so a made-up header can't change it.
- Through Vercel: `entries=4 via-vercel=true trust-proxy=3` (4 without it too). Vercel
  **replaces** the header: `[visitor, Vercel, hop, hop]`. With n=3, `req.ip` = Vercel's IP.
- A third path: Vercel's servers calling `API_URL` (Server Components) look like direct
  requests (`entries=3`), but still have `x-vercel-id`; `req.ip` = Vercel's server IP. All of
  them are GETs that aren't rate-limited. So `x-vercel-id` doesn't mean "came through the
  rewrite".
So `TRUST_PROXY_HOPS=3` (set on Render by me) is the only value nobody can fake. With the
limits on, Vercel users share the login and sign-up limits per Vercel IP until PR 2.
**Proven in production (26 Nov, after 0ac898d went Live at 07:42:36 UTC):** straight to
Render, made-up `ratelimit-probe-…@example.com` emails and a wrong password. No real account
was used. Login only reads Postgres for an unknown email, so nothing was written there; only
Redis counters, which expire.
- A, per-IP limit: 11 logins with a different email each, 07:43:27–07:43:37. 1–10 → `401`;
  11th → `429`, `Retry-After: 23` (37 s into the minute, window ends at 07:44:00).
- B, per-account wait: after the window reset, 6 logins with one email, 07:44:06–07:44:11.
  1–5 → `401`; 6th → `429`, `Retry-After: 30` (the first wait after 5 failures; only 6
  requests in that minute, so not the IP limit).
- C, a normal read: `GET /api/v1/events?limit=1` at 07:44:11 → `200`.
Revisit if: requests on Render stop arriving on loopback (then the exemption is harmless but
still not needed there).

## 068 — Seat holds and ticket checks limited per user; login and sign-up stay per IP
Date: 2026-11-26 (issue #85)
**Problem:** with `TRUST_PROXY_HOPS=3` (decision 067), everyone who comes through the Vercel
rewrite has Vercel's IP. Per-IP limits on holds and ticket checks meant all visitors shared
30 holds and 120 ticket checks a minute: a busy sale or two doors scanning could hit it.
**Options:**
(1) keep per IP and raise the numbers: still one shared bucket, and still higher for anyone
calling Render directly
(2) a secret header on the Vercel route so the API can trust 4 hops for those requests:
fixes every route, but needs a secret in Vercel and Render, a `proxy.ts`, and rotation
(3) (chosen) **per user where we know the user:** holds and ticket checks need a login, so
count them by the user id from the session (`limitByUser`, after `requireAuth`). Login and
sign-up stay per IP: there is no user yet.
**Why the user id:** it comes from the session, so it can't be faked and doesn't depend on
proxies. Two people behind one IP (Vercel, an office, a venue's Wi-Fi) don't share a limit, and
one person can't get more by changing IP. Same numbers, now per user: 30 holds a minute (a
person never needs more) and 120 ticket checks a minute (2 a second at one door).
Ticket checks count before `requireRole`, so an attendee calling it is counted too (403s).
**Trade-offs:**
- **Not logged in → 401, never counted.** No session cookie: `requireAuth` answers without a
  database call. A made-up cookie: one Postgres read (`findUnique` on the session id, the
  primary key) and a 401, with no limit on how many. Cheap, but not free; an edge rate limit
  would stop a flood (README, "How I'd scale this").
- **Rejected: a per-IP limit for requests that fail `requireAuth`.** After `requireAuth` (so
  logged-in users are never counted), it saves no reads: we only know a made-up cookie failed
  after the Postgres lookup, so a flood still costs 1 read per request and only the 401 becomes
  a 429. It also adds a Redis INCR per failed request, which uses the Upstash free quota (062).
  Before `requireAuth` (checking the IP's count first, to skip the read), it would block
  everyone on that IP, logged in or not; behind Vercel that is every visitor, so anyone could
  block holds and ticket checks for all Vercel users.
- **Login and sign-up are shared per Vercel IP:** all visitors through Vercel share 10 logins
  a minute and 10 sign-ups an hour. Fine for a small site; nobody can fake their IP, and the
  per-account login wait (065) doesn't depend on the IP.
- **A third path:** Vercel's servers calling `API_URL` (Server Components) arrive with 3
  entries, like direct calls; `req.ip` is Vercel's server IP. Seen at 07:13:30 and 07:41:20
  UTC; all are GETs that aren't limited.
**How I'd fix it at scale:** option 2. Vercel's proxy adds a secret header, the API compares
it in constant time and trusts 4 hops only then; each visitor gets their own IP on login and
sign-up, and direct callers still can't fake theirs.
Revisit if: login or sign-up are hit by the shared Vercel limit (real users get 429), or
holds or ticket checks move to a Server Action (the session cookie is forwarded, so per user
still works).
**Update (2 Dec 2026, #109): the Google sign-in callback is limited per IP too**
(`googleCallback`, 10 a minute, like login), after CodeQL alert #5. Its state check compares
the query with a cookie the caller sends, so made-up pairs pass it, and each would make the
API call Google's token endpoint. Same trade-off as login and sign-up (064): every visitor
through Vercel shares Vercel's IP, so 10 Google sign-ins in one minute across the whole site
would block the 11th; that person sees a JSON 429 page (the callback is a browser navigation,
not a fetch) and can try again within a minute. Fixed the same way as above (a secret header).

## 069 — Reminders while the API sleeps: a known limitation, made visible with logs
Date: 2026-11-26 (issue #87)
**Problem:** `wake-api.yml` (decision 052) is set for every 3 hours, but from 24 Nov 15:25 to
26 Nov 08:30 UTC only 4 of about 13 slots ran (25 Nov 02:22, 12:45, 23:36; 26 Nov 08:09),
each 0.5 to 2.3 hours late, about 10 hours apart. All 4 succeeded; nothing was cancelled.
GitHub's docs say scheduled runs can be delayed under load and "some queued jobs may be
dropped". A due reminder waits in pg-boss's table (kept 14 days after `startAfter`) and is
sent on the next wake-up; if the event has started by then, it is skipped. Neither case was
logged.
**What a wake-up costs:** while the API is awake, pg-boss queries Postgres about 40 times a
minute, never more than 5 s apart (2 workers every 5 s, the flow check every 5 s, a
heartbeat every 30 s, supervise / queue cache / bam every 60 s; pg-boss 12.39.0 defaults
and our `jobs.ts`). Neon scales to zero only after 5 minutes idle, so it stays awake as
long as Render does, plus 5 minutes.
**Options:**
(1) hourly schedule at an off-peak minute, with a first step that skips the call if a run
succeeded in the last 150 minutes: free, but more moving parts (`actions: read`
permission, `gh run list` in the workflow) for a demo app, and still best-effort
(2) cron-job.org: precise to the minute, free, but needs a new account
(3) UptimeRobot every 5 minutes: needs a new account, and keeps Render and Neon awake
24/7 (~720 of 750 Render hours; ~180 CU-hours, over Neon's free 100)
(4) a paid always-on instance: fixes it properly, but costs money
(5) (chosen) **keep the 3-hour schedule, call it a known limitation, and log it:**
`[jobs] reminder sent late by Xh Ym` when sent more than 15 minutes after the reminder
time, and `[jobs] reminder missed: event already started` when skipped for that reason
**Why:** no money and no new accounts; the cost stays at my decision 052 estimate (about 8
wake-ups a day: ~65 Render hours and ~21 Neon CU-hours a month, before real traffic and dev
use). The logs turn a silent failure into a number I can see, and the README says it
honestly.
**Details:** 15 minutes, because a normal poll is seconds, so later means the API was
asleep. "Sent late" is logged only when the email really went out (in Resend's sandbox
most reminders are skipped, so this line will be rare until there's a domain). The lines
hold the idempotency key (booking id + start time), like the `[email]` lines, never an
address.
**Trade-off:** reminders arrive between about 14 and 24 hours before the event instead of
24, and a reminder can be missed if no wake-up happens in the 24 hours before the event.
**Phase 8:** an UptimeRobot monitor must point at a Vercel-only URL, never the API's
`/health`, for the cost reason in option 3.
Revisit if: missed lines appear in the logs, real users depend on reminders, or the API
moves to an always-on plan (then delete `wake-api.yml`).
Sources: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule ,
https://docs.github.com/en/billing/concepts/product-billing/github-actions ,
https://render.com/docs/free , https://neon.com/docs/introduction/plans ,
https://pgboss.io/api/constructor

## 070 — Prisma's pool: 5 connections, and fail after 5 s when it's full
Date: 2026-11-26 (issue #87)
**Problem:** `prisma.ts` passed only `connectionString`, so pg's pool defaults applied: up to
10 connections and `connectionTimeoutMillis: 0`, which means a request waits forever when
all are busy. Prisma 7 takes pool settings from the driver adapter, not `connection_limit`
in the URL. Neon's 0.25 CU compute allows 112 connections, 7 reserved for Neon.
**Options:**
(1) keep pg's defaults and write them down: no change, but a full pool hangs requests
(2) (chosen) **set them:** `max: 5, connectionTimeoutMillis: 5000` on `PrismaPg`
(3) Neon's pooler (PgBouncer, transaction mode) for Prisma: needs a new `DATABASE_URL` in
Render, a direct URL for `prisma migrate`, and pg-boss kept on a direct connection. Worth it
with many instances or serverless functions, not one API
**Why:** one instance doesn't need 10; with pg-boss's 3 that's at most 8 connections. A
full pool now gives an error after 5 s (a 500 in the logs) instead of a hanging request.
**Trade-off:** under a burst, requests queue for one of 5 connections; more than 5 s of
queueing fails instead of finishing slowly. The full test suite, including the locking
tests, still passes with 5.
Revisit if: we run more than one API instance (then option 3), or logs show pool timeouts.
Sources: https://neon.com/docs/connect/connection-pooling , https://neon.com/docs/manage/endpoints ,
https://www.prisma.io/docs/orm/v6/prisma-client/setup-and-configuration/databases-connections/connection-pool

## 071 — Indexes for the list pages, measured with EXPLAIN ANALYZE
Date: 2026-11-26 (issue #89)
**Problem:** apart from unique columns and `Session(userId)`, nothing was indexed. Postgres
doesn't index foreign keys on its own, so every list page read the whole Event or Booking
table and sorted it. With a few dozen rows that's free; it grows with every booking.
**Measured:** on the dev branch with seeded data (`npm run lab:seed`: 20,000 events, 100,000
bookings, 2,050 users, `faker.seed(42)`), `npm run lab:explain` runs each query 7 times
with `EXPLAIN (ANALYZE, BUFFERS)` (Postgres's own time, no network). Raw output:
`docs/perf/explain-before.txt`, `docs/perf/explain-after.txt`.

| Query (route) | Before: plan | Before: median ms | After: plan | After: median ms | Buffers before → after |
|---|---|---|---|---|---|
| Public list (`GET /events`) | Seq Scan + top-N sort | 3.11 | Index Scan `Event_status_startsAt_id_idx` | 0.039 | 1019 → 15 |
| My events (`GET /events/mine`) | Seq Scan + sort | 2.47 | Index Scan Backward `Event_organiserId_startsAt_idx` | 0.048 | 1019 → 17 |
| My tickets (`GET /bookings/mine`) | Seq Scan + sort | 8.28 | Index Scan Backward `Booking_userId_createdAt_idx` | 0.114 | 3031 → 54 |
| Seats taken, 12 events (`seatsTakenByEvent`) | Seq Scan + group | 12.48 | Bitmap Index Scan `Booking_eventId_status_idx` | 0.174 | 3031 → 102 |
| Organiser bookings (`/mine/:id/bookings`) | Seq Scan + sort | 8.50 | Bitmap Index Scan `Booking_eventId_status_idx` | 0.070 | 3031 → 19 |

**Chosen indexes** (equality columns first, then the column we sort or range on):
- `Event(status, startsAt, id)`: public list (`status = PUBLISHED`, `startsAt > now`,
  `ORDER BY startsAt, id`); `id` makes the keyset cursor fully ordered by the index
- `Event(organiserId, startsAt)`: "My events", read backwards for `DESC`
- `Booking(userId, createdAt)`: "My tickets", and `expireHolds` for one user
- `Booking(eventId, status)`: seats taken (also inside the booking transaction) and the
  organiser dashboard
**Options considered:** (1) no indexes until it's slow: cheap now, but plans change
silently as data grows; (2) one index per foreign key only (`userId`, `eventId`,
`organiserId`): helps the filters but still sorts every matching row; (3) (chosen)
composite indexes shaped like each query's WHERE + ORDER BY.
**Trade-off:** every insert or update of a booking or event now also updates 2 indexes
(slightly slower writes, more storage). Fine for a read-heavy site. Not covered: search
(`title ILIKE '%q%'`) can't use a b-tree index; a `pg_trgm` index would be the next step if
search gets slow. `CREATE INDEX` (not `CONCURRENTLY`) blocks writes to the table while it
builds: milliseconds on today's production tables, but at scale I'd build indexes
`CONCURRENTLY` in a migration of its own.
**N+1 check:** none found. `query-count.test.ts` counts the SQL queries of one request (Prisma
emits a query event in tests only) for 1 row and for 10: My tickets, My events, the
organiser dashboard and public search make the same number either way (`include` and the
seat `groupBy` are one query each for the whole page). A deliberate N+1 (one event lookup
per booking) turned 6 queries into 15 and failed the test.
Revisit if: a slow query shows up in production, search gets slow (trigram index), or
writes become the bottleneck.

## 072 — Cache-Control: no-store on every API answer, the public GETs included
Date: 2026-11-26, changed 2026-11-30 (issue #91)
**Problem:** the API sent no Cache-Control, so Vercel added `public, max-age=0,
must-revalidate` to every answer through the rewrite, a 401 from `/auth/me` included.
Vercel honours upstream `Cache-Control` on external rewrites (on by default for projects
created after 6 Apr 2026), and its docs don't say a request with a `Cookie` header is never
cached. So the API has to say, on every answer, who may keep it.
**Options for the public GETs** (event list, search, one event):
(A) a short CDN cache (`s-maxage=5, stale-while-revalidate=25`) and amend 063: seats left up
to ~30 s old, display only
(B) (chosen) **`private, no-store` like everything else**
(C) cache the event details at the CDN and fetch seats left from a separate uncached
endpoint: right at scale (README, "How I'd scale this"), but more code and one more request
per page
(D) a smaller window (`s-maxage=1`, no stale): still caches seats, just for less time
**Why B:** every one of these answers includes seats left (`withSeatsLeft` in
`routes/events.ts`), and decision 063 says seats left is never cached. With A, a page could
say "3 left" for an event that just sold out; the hold would still refuse (it counts in a
transaction), so nothing is oversold, but the visitor finds out late. The gain from A is
small: Server Components call Render directly (`API_URL`), not through Vercel's CDN, so only
client-side "Load more" and search would have used it.
**Checked:** none of these routes depends on the cookie (no `requireAuth`, no `getUser`,
`status: PUBLISHED` hard-coded, `meetingLink` omitted); an organiser's draft is only served by
`/events/mine/:id`. So a shared cache would have been safe from a privacy point of view; the
reason for B is seats left.
**Default for every `/api` answer:** `private, no-store`, set by one middleware before the
routers, and again in the error handler. Private answers can never end up in a shared
cache, whatever changes later.
**Also in this PR:** the home page's loading skeleton now has the real page's shape (filter
row and 6 cards instead of 3), because the footer moved when the list streamed in (CLS 0.05
on desktop). Images: no raster images (the QR code is an SVG data URL, fonts use
`next/font`), so nothing for `next/image` to do; if cover images are shown later, they should
use `next/image` with `remotePatterns`.
**Trade-off:** every public request reaches Render (and wakes it if it sleeps); no CDN help on
a traffic spike. Fine at this size.
Revisit if: traffic grows: then option C, with a cache tag per event to purge on edit.
Sources: https://vercel.com/docs/rewrites , https://vercel.com/docs/headers/cache-control-headers ,
https://vercel.com/docs/caching/cdn-cache

## 073 — Live "seats left" counter: not built; how I would build it
Date: 2026-11-26 (issue #91)
**Today:** seats left is fresh on every page load (never cached in Redis, decision 063; at
never cached at Vercel's CDN either, decision 072), and the hold is the source of truth: it locks
the event row and counts in a transaction, so the last seat can't be sold twice.
**Options for a live counter:**
(1) polling: the event page asks `GET /events/:id` every 10–30 s. Simplest, works through
Vercel's rewrite; but every request reaches Render (no CDN cache, decision 072), and every
open tab keeps Render (and Neon) awake, which on free plans uses the monthly hours (decision
069)
(2) Server-Sent Events: one long HTTP response per viewer, the API pushes
`seatsLeft` when a hold, payment or expiry changes it. One-way, plain HTTP, reconnects by
itself; needs a fan-out between API instances (Redis pub/sub, or Postgres LISTEN/NOTIFY on
a direct connection, decision 050) and long-lived connections that Vercel's rewrite and
Render's free plan aren't built for
(3) WebSockets: two-way, which a counter doesn't need; more infrastructure
**Chosen: not built.** On free plans it would keep the API and database awake all day, and
the honest number is already shown on every load and checked at hold time.
**How I'd build it at scale:** SSE from the API (or a small separate service) at a URL the
browser calls directly, events published on a Redis channel when seats change, the page
updating the number with a polite `aria-live` region that announces only meaningful
changes (e.g. "5 seats left", "Sold out"), not every tick, and falling back to the value from
the page load if the stream drops.
Revisit if: real sales sell out fast enough that people see stale numbers and fail at hold
time, or the API moves to an always-on plan.

## 074 — Tests check only data they created
Date: 2026-11-30 (issue #93)
**Problem:** `events.test.ts` failed about once in 3 full `npm test` runs. Reproduced on 30
Nov: `GET /api/v1/events/:id › returns one event with seatsLeft` expected 200 and got 404.
The test took the first event of the whole public list and then asked for it by id. Test
files run in parallel on one database, and the soonest event often belonged to another file
(`reminders`, `query-count`, `cache-headers` create events hours or days ahead), whose
`afterAll` deleted it between the two requests. The list is also cached for up to 30 s, which
widens that window. A second test ("only published, upcoming events") looped over whatever
the list held, so on an empty database (CI, phase 8) it checked nothing and passed.
**Options considered:**
(1) retry failed tests (`jest.retryTimes`): hides the cause, and a real bug that fails
sometimes would hide the same way
(2) run test files one at a time (`--runInBand`): the overlap goes away, but the suite gets
slower and parallel runs stop catching the cleanup bugs they caught before (#83)
(3) give every test file its own database or schema: full isolation, but more setup (create,
migrate, drop per worker) than this project needs today
(4) **each test creates the data it checks**, with a unique tag in the title, and reads only
that (search by the tag, or ask for its own id)
**Choice and why:** (4). It fixes the cause, not the symptom: a test that reads only its own
rows can't be broken by another file's setup or cleanup, and it works the same on the dev
database and on an empty CI database. The other `describe` blocks in this file already did
this; the two tests were the exceptions. A shape-only check of the unsearched list stays
(status 200, `events` array, `nextCursor`), because that holds for any data.
**Trade-off accepted:** more setup code per test, and the list rule is now tested through
search (`?q=<tag>`), not through plain browsing. Both use the same query in
`routes/events.ts`, so the rule is the same; the browse-only part (the cache) has its own
tests in `event-cache.test.ts`. Breaking on purpose showed one more thing: the "upcoming"
rule exists twice (in the query, and again after the cache), so removing only one of them
changes nothing a user sees and no test fails; removing both fails this test.
**What changes at scale:** with many people and a CI that runs many jobs at once, shared
test data gets worse, not better. Common next steps: a database per CI job (a container,
as in decision 075), a schema or transaction per test that is rolled back at the end, and
a rule that any retried or flaky test is treated as a bug with an owner, not muted.

## 075 — CI database: a throwaway Postgres container per job
Date: 2026-11-30 (issue #93)
**Problem:** the API tests need a real Postgres (row locks, transactions, pg-boss). Locally
they use the Neon dev branch. CI needs a database too, and on 30 Nov the dev branch showed
why sharing it is risky: the first run after it had been idle failed 13 tests on Jest's 5 s
limit (Neon waking up), and one of them left 13 users and 10 events behind.
**Options considered:**
(1) the Neon dev URL as a GitHub secret: same database as local work, so a CI run and a
local run delete each other's prefixed test data; cold starts; uses the free plan's 100
compute-hours; secrets aren't given to PRs from forks
(2) a new Neon branch per CI run (Neon's API): isolated, but needs an API key secret, a
create and delete step, and still has cold starts and compute-hours
(3) **a Postgres service container in each job:** GitHub starts `postgres:18` next to the
job, waits for its health check, and deletes it afterwards
**Choice and why:** (3). Every run starts from an empty database built by `prisma migrate
deploy`, so the result depends only on the code in the PR. No secret, no network, no
compute-hours, nothing shared with my laptop. Version 18, because Neon dev reports 18.7.
**Trade-off accepted:** CI isn't Neon. Differences between plain Postgres and Neon (its
pooler, cold starts, connection limits, extensions) aren't tested; that's what the dev
branch and Vercel Previews still cover. An empty database also means tests must create
their own data (decision 074), and e2e needs the seed run first.
**What changes at scale:** the same pattern, plus a test database per test worker or per
test (schemas or rolled-back transactions) so suites can run in parallel without prefixes;
a nightly job against a real copy of the production setup (same provider, same pooler) to
catch what the container can't; pinning the exact minor version Neon runs.

## 076 — CI is the merge gate
Date: 2026-11-30 (issue #93)
**Problem:** until now "it works" meant my laptop: tests ran when I remembered, against a
shared database, and nothing stopped a red change from reaching `main` (Render deploys
`main` on every commit). I need a check that runs on every PR, the same way every time, and
that `main` can require.
**Options considered:**
(1) one job that does everything: simple, but one slow part delays all feedback, and a red
result doesn't say which part failed
(2) **four jobs, one per thing that can break:** `api` (lint, format, build, migrations,
drift check, tests), `web` (lint, format, tests, build), `api-docker` (image builds, starts,
reports healthy, runs as non-root, has no dev dependencies, stops cleanly on SIGTERM), `e2e`
(Playwright against the production build of the web app, the API and a seeded database)
(3) path filters, so an API-only PR skips the web job: faster, but a required check that
doesn't run never reports, and GitHub then waits for it forever
**Choice and why:** (2), on every PR and every push to `main`, no path filters, no secrets.
Each job id is the check name branch protection requires: `api`, `web`, `api-docker`,
`e2e`. Settings for `main` (I click them): require those 4 checks; block force pushes and
deletion; no required approvals (I work alone, so an approval would be me approving
myself); "require branches to be up to date" off (only I merge, so `main` rarely moves under
a PR). CodeQL and Vercel are not required: CodeQL's findings need a person to judge them,
and the Vercel check depends on Vercel. `format:check` is included, after one commit that
only formats (its hash is in `.git-blame-ignore-revs`, so `git blame` skips it).
**e2e: an exception to 074.** In CI only, a failed e2e test is retried once. A browser test
has more moving parts (two servers, a real browser) than a Jest test, and one slow moment
shouldn't block a merge. The rule that keeps this honest: every retried test is reported as
"flaky" (Playwright's list and GitHub reporters, which add a warning to the PR), and a
flaky test is a bug to fix, not something to retry forever. Locally there are no retries.
The known flaky one, `scan.spec.ts`, was investigated instead of relied on: both failures
were on a cold dev server, which compiles each page on its first visit (once over 15 s). CI
runs e2e against `next build` + `next start`, where nothing compiles during a visit: 3 local
runs, 20/20 each, no retries used.
**The real-Stripe e2e test** (Pay → the API creates a real Checkout session → Stripe's page):
(a) **skip it in CI** (chosen for now, my call to revisit): the test skips when there's no
`STRIPE_SECRET_KEY`, the skip shows in the report, and it still runs locally. Gap: CI never
checks that our call to Stripe's API still works
(b) a Stripe test-mode key as a GitHub secret: tests the real call, but CI then depends on
Stripe's network, secrets aren't given to PRs from forks (the test would skip there
anyway), and the key would have to be kept safe like any other
(c) `stripe-mock` (Stripe's official mock server): it's stateless and its answers are
hard-coded fixtures; the README doesn't name Checkout sessions or webhooks and calls it a
tool for "basic sanity checks". So the redirect to a real Checkout page can't happen; it
would only test that the request is well formed
Everything after Stripe (the signed webhook, the waiting page, the ticket) is still tested
in CI: the tests sign the webhook with a made-up secret that the API is given too.
**Trade-off accepted:** every PR waits for 4 jobs (a few minutes; free on public repos with
GitHub's standard runners); a formatting slip fails CI; one e2e test doesn't run in CI.
**What changes at scale:** a merge queue (each PR tested on top of the latest `main` before
it lands), required reviews from code owners, test splitting across machines, caching
browsers and build output, a flaky-test dashboard with owners, and contract tests or a
sandbox account for third parties like Stripe instead of skipping.
**Automatic dependency updates: none (changed on 30 Nov, before merging).**
*Problem:* dependencies get security fixes, and nothing tells me when one matters for this
app. *Options considered:* (1) Dependabot (GitHub's own; I had it configured with every
update grouped into one PR per folder a week); (2) Renovate (more options, e.g. automerge
rules and a dashboard issue, but an app to install); (3) **none**: I update dependencies
myself, at the start of each phase, with `npm outdated` and `npm audit` (never `npm audit
fix --force`), and the change goes through CI like any other. *Choice and why:* (3). This
is a solo portfolio project: weekly update PRs would mostly be noise I'd merge without
reading, and the point of this repo is that I can explain every change in it. CodeQL stays
(it scans our own code, not our dependencies). *Trade-off accepted:* a security fix in a
dependency reaches this app only when I look, which could be weeks; nothing reminds me.
*What changes at scale (in a team):* Dependabot or Renovate, so security fixes arrive as
pull requests that CI has already tested, with security updates separate from routine
version bumps, an owner who reviews them each week, and alerts for known vulnerabilities
turned on (README, "Next steps in a team").

## 077 — Docker: an API image built and tested only in CI
Date: 2026-11-30 (issue #93)
**Problem:** phase 8 asks for Docker: one image that runs the same everywhere, instead of
"install the right Node, run these commands". Docker isn't installed on my laptop and I
won't install it. Render runs the API with its own Node runtime today.
**Options considered:**
(1) install Docker Desktop locally: the usual way, but heavy on this laptop, and not needed
to learn what an image is
(2) **write the Dockerfile, build and test it only in GitHub Actions**, keep Render as it is
(3) also switch Render to deploy the image: the image would be what runs in production,
but it's a Render setting change, and its free plan already builds from the repo
**Choice and why:** (2). The `api-docker` job builds the image on every PR and checks it
like a user of it would: it starts against a real Postgres, Docker's `HEALTHCHECK` reports
healthy, it runs as the `node` user (not root), neither TypeScript nor the Prisma CLI is in
it (the size of `node_modules` is printed), the app's modules and argon2's native binding
load inside the container (Linux, where it runs), and `docker stop` ends with exit code 0
(graceful shutdown, 080). The image: a build stage (install everything, `prisma generate`,
`tsc`, `npm prune --omit=dev --omit=optional`) and a final stage with only `package.json`,
the production `node_modules` and `dist`; `node:22.23.5-slim`, the same version as Render's
`NODE_VERSION` (this revisits 054: the image pins the version itself); started with `node`,
not `npm start`, because npm doesn't pass SIGTERM on.
**No Prisma CLI in the image, on purpose.** A CLI that can run migrations against whatever
`DATABASE_URL` the container has doesn't belong in the app's container, and it's ~260 MB of
tooling. So if this image were ever deployed, migrations would run as a **separate release
step** (a one-off job with the CLI, before the new image takes traffic), not from the app
container. Render is unaffected: it builds from source and runs `prisma migrate deploy` in
its build step, as before.
**Found by CI on the first run (#96):** `npm prune --omit=dev` left TypeScript and the Prisma
CLI in the image. `@prisma/client` (a production dependency) lists `prisma` and `typescript`
as *optional peer dependencies*; since both are also our devDependencies, npm marks them and
~120 packages they pull in as `devOptional`, and `--omit=dev` alone keeps those. Adding
`--omit=optional` took `node_modules` from 384 MB to 124 MB (measured on a copy). It also
drops every other optional dependency; today the only one is `pg-cloudflare` (Cloudflare
Workers only). Rejected: deleting named folders (breaks silently when Prisma changes what it
pulls in) and loosening the check (it found a real problem).
**Trade-off accepted:** the image is tested but not what production runs, so a difference
between Render's Node runtime and the image can exist unnoticed. Node's version is now
written in three places (Render, the Dockerfile, the CI workflow), and I change all three
together by hand. No local `docker run`: problems with the image show up in
CI, a few minutes later than they would locally. `--omit=optional` means a future
production package that needs an optional dependency at runtime would be missing it; the
in-container smoke step catches that only if the module loads when the app starts.
**What changes at scale:** the image becomes the thing that's deployed: built once per
commit, tagged with the commit hash, pushed to a registry, scanned for vulnerabilities, and
the exact same image goes to staging and production (rollback = run the previous tag).
Migrations move to their own step or job that runs before the new image takes traffic.

## 078 — Uptime monitoring: no UptimeRobot
Date: 2026-11-30 (issue #93)
**Problem:** phase 8's plan included UptimeRobot for uptime checks. On free plans, a check
is also traffic: Render's free API sleeps after 15 minutes without requests, and Neon's
free compute suspends when idle (decision 069).
**Options considered:**
(1) UptimeRobot on the API's `/health` every 5 minutes: real uptime data, but it keeps
Render awake 24/7 (~720 of the workspace's 750 free hours a month) and, if `/health` ever
touched the database, Neon too (over the free 100 compute-hours, which suspends it)
(2) UptimeRobot on a Vercel page that never calls the API: free and harmless, but it only
tells me Vercel is up, which isn't where problems happen
(3) **no uptime checker:** rely on what already exists: wake-api's run results (069), the
late and missed reminder logs, and Sentry's error alerts (phase 8b)
**Choice and why:** (3). An uptime check that changes the thing it measures (the API never
sleeps) gives misleading data and costs the free hours the app needs. Downtime here would
show up as errors (Sentry) or failed wake-api runs (an email from GitHub).
**Trade-off accepted:** no alert when the API is down while nobody uses it, and no uptime
percentage to quote. A cold start (up to a minute) looks like slowness, not downtime.
**What changes at scale:** on an always-on plan, uptime checks from several regions against
a health endpoint that checks its dependencies, alerting when 2+ regions fail, a public
status page, and SLOs (e.g. 99.9 % of requests succeed) with alerts on the error budget.

## 079 — Rollback and migrations: forward-only and backwards-compatible
Date: 2026-11-30 (issue #93)
**Problem:** a rollback means running older code. Render runs `prisma migrate deploy` in its
build step, before the new code takes traffic, and the old code keeps serving until then.
So for a while old code runs on the new schema, and after a rollback it runs on it for good.
If a migration renames or drops a column the old code uses, both the deploy window and the
rollback break.
**Options considered:**
(1) down migrations (undo scripts), run when rolling back: Prisma Migrate doesn't generate
them, and undoing a dropped column can't bring its data back
(2) restore a database backup on rollback: loses every booking made since the backup
(3) **forward-only, backwards-compatible migrations ("expand, then contract"):** a change
that would break old code is split over several deploys: add the new column (expand),
deploy code that writes both and reads the new one, then remove the old column in a later
deploy (contract), once no running or rollback-able code uses it
**Choice and why:** (3). Each migration on its own is safe for the code before it, so
rollback is only "redeploy the previous commit" (Render: Deploys → Rollback, or revert on
`main`), and the schema is never rolled back. If a migration itself is wrong, the fix is a
new migration. The drift check in CI (076) makes sure `schema.prisma` and the migrations
agree. My rule: I stop before merging any PR that has a migration and check it's an expand
or a contract, never both at once.
**Trade-off accepted:** a rename takes 2–3 PRs instead of one, and old columns stay around
for a while. Rolling back code doesn't undo data the new code wrote.
**What changes at scale:** the same rule, enforced by tools: a migration linter that flags
`DROP`/`RENAME`/`NOT NULL` without a default, locks checked on big tables (add indexes
`CONCURRENTLY`), backfills done in batches by a job rather than in the migration, and
point-in-time recovery for the rare real data disaster.

## 080 — Graceful shutdown on SIGTERM
Date: 2026-11-30 (issue #93)
**Problem:** Render stops an instance by sending SIGTERM, then SIGKILL after its shutdown
delay (default 30 s, configurable 1–300 s in render.yaml or the API). Our handler called
`server.close()` without waiting and then exited at once, so a request in progress could be
cut off mid-way; the Prisma pool was never closed; there was no deadline; Ctrl+C (SIGINT)
wasn't handled. Render's docs don't say whether a free instance that spins down after 15
minutes gets SIGTERM too; not confirmed.
**Options considered:**
(1) exit straight away on SIGTERM: simplest, cuts off requests and a job being sent
(2) do nothing and let SIGKILL end it: the same, 30 s later
(3) **stop in order, inside our own deadline:** close the server and wait for requests in
progress, then stop pg-boss (it finishes the job it's running, up to 15 s), then close the
Prisma pool, then exit 0; if anything hangs, exit 1 at 25 s, before Render's 30 s
**Choice and why:** (3). The order follows what depends on what: a request can confirm a
booking, which saves an email job (pg-boss) in a transaction (Prisma), so requests finish
first and the pool closes last. pg-boss's own default wait is 30 s, the whole window, so
it gets 15 s. Each step runs even if an earlier one failed. A second signal is ignored.
SIGINT is handled the same way. In Docker the app is started with `node` (not `npm`), so the
signal reaches it; CI checks that `docker stop` ends with exit code 0.
**Trade-off accepted:** a request that takes longer than ~25 s is still cut off, and an
email job that takes over 15 s to send is stopped (pg-boss retries it later, so it's sent
late, not lost). New code in the start-up path that every deploy runs.
**What changes at scale:** with several instances behind a load balancer: fail the health
check first ("draining"), wait for the balancer to stop sending traffic, then close; long
jobs are made resumable or split up; the shutdown delay is tuned to the slowest request and
job; deploys roll one instance at a time.

## 081 — No deploy gate: Render deploys `main` without waiting for CI (known limitation)
Date: 2026-12-01 (issue #98)
**Problem:** Render deploys every commit on `main` straight away ("On Commit"), while CI on
`main` runs at the same time; nothing makes the deploy wait for the result. The PR's checks
passed, but on the PR's own branch: with "require branches to be up to date" off (082), a
squash merge can put the PR on top of a `main` that moved since, a combination CI never
tested. And Render's build runs `prisma migrate deploy`, so a migration in that commit
reaches the production database before CI on `main` reports. Seen on the first run on
`main` (`a1a4aca`, 1 Dec): CI passed, but Render was already building in parallel.
**Options considered:**
(A) **document it, change nothing**
(B) Render's Auto-Deploy "After CI Checks Pass" (service Settings): Render deploys only if
*all* checks on the commit pass; one failing check, or zero checks, means no deploy
(render.com/docs/deploys, read 30 Nov). The docs don't say whether only required checks
count (CodeQL would also be waited for) or whether it's on the free plan; not checked.
(C) the ruleset's "require branches to be up to date" (`strict_required_status_checks_policy:
true`): a PR can only merge once it includes the latest `main` and its checks passed on that,
so the tested combination is the one that lands. Costs an "update branch" and a full CI run
whenever `main` moved.
**Choice and why:** (A). This is a solo project with one PR open at a time, and I rebase a
PR on `main` before merging it, so `main` almost never moves under a PR: the combination
that lands is in practice the one CI tested. No setting is changed; Render stays on "On
Commit", the ruleset stays as in 082.
**Trade-off accepted:** a broken merge combination could reach production, including a
migration (which can't be rolled back, 079), before CI on `main` reports red. CI on `main`
still runs, so I'd find out within minutes, but after the deploy, not before it.
**What would change my mind (and what changes at scale):** more than one PR open at a time,
or a second person merging. Then (B): Render waits for CI on `main`, so a red `main` is never
deployed (with a check that it works on the plan in use and which checks it waits for). In a
team, also a merge queue (each PR tested on top of the latest `main` before it lands) and
migrations as their own release step before the new code takes traffic (077).

## 082 — `main` is protected by a repository ruleset
Date: 2026-12-01 (issue #98)
**Problem:** CI (076) only reports. Nothing stopped a push straight to `main`, a merge with
a red check, a force push that rewrites history, or deleting `main`. Render deploys every
commit on `main` ("On Commit"), so any of those reaches production. "I always open a PR"
was a habit, not a rule.
**Options considered:**
(1) discipline only: no setup, but one tired evening is enough
(2) classic branch protection (Settings → Branches): works, but one rule set per branch
pattern, and GitHub now points new setups to rulesets
(3) **a repository ruleset** (Settings → Rules → Rulesets), created with the REST API
(`POST /repos/{owner}/{repo}/rulesets`): several rules in one named object that can be
switched between active and disabled, listed per branch by `GET /rules/branches/main`, and
the same model GitHub uses for organisation-wide rules
For the bypass list: (a) let repository admins (me) bypass, or (b) **nobody**.
**Choice and why:** (3) with (b). Ruleset "protect main" (id 28485607), enforcement active,
target the default branch (`~DEFAULT_BRANCH`, so it follows a rename):
- block deletion; block force pushes (`non_fast_forward`)
- require a pull request with 0 approvals: every change goes through a PR, so it gets CI
  and leaves a reviewable record, but I can merge my own (an approval from myself proves
  nothing)
- required status checks `api`, `web`, `api-docker`, `e2e`, pinned to the GitHub Actions
  app (`integration_id` 15368). Pinned, so a check with the same name from another app
  can't turn it green; Vercel (app 8329) and CodeQL are not required (076)
- "require branches to be up to date" off (`strict_required_status_checks_policy: false`):
  only I merge, so `main` rarely moves under an open PR, and turning it on would mean an
  extra "update branch" and a full CI run for every merge
- empty bypass list: the rules apply to me too. A rule I can skip "just this once" is the
  habit from option (1) again; the point is that red code can't reach Render.
GitHub filled in two defaults I didn't send: all three merge methods stay allowed (I use
squash), and `require_extra_approval_for_unattributed_changes: true` (a preview feature).
**Trade-off accepted:** no direct push for an urgent one-line fix: it waits for a PR and
four jobs (a few minutes). If GitHub Actions itself is down, nothing can merge; the way out
is to switch the ruleset to disabled in Settings, which is a visible, deliberate step, then
back. Dependabot isn't used (076), so no bot needs to bypass. The required check names are
the job ids in `ci.yml`: renaming a job without updating the ruleset blocks every PR.
**What changes in a team:** at least 1 required approval, with "dismiss stale approvals on
push" and "require approval of the most recent push", so nobody merges code no one else saw;
code owners for sensitive folders (payments, auth, migrations); review threads resolved
before merge; a merge queue instead of "up to date" (each PR tested on top of the latest
`main` without everyone rebasing); squash as the only merge method; a bypass list that names
a role (e.g. a release manager) or a deploy bot, never everyone with admin; and
organisation-level rulesets so every repository gets the same baseline.

## 083 — Structured logs: pino, JSON lines, no personal data
Date: 2026-12-02 (issue #101)
**Problem:** the API logged with `console.*`: free text, no level a tool can filter on, and
nothing tying the lines of one request together. A logged error printed whatever its message
held, and a database driver error can contain the database host (Prisma: "Can't reach
database server at `ep-….neon.tech:5432`") or, in the worst case, a connection string.
**Options considered:**
(1) keep `console.*` with better messages: no dependency, but still text; levels and context
by convention only
(2) **pino** (10.4.0, checked 2 Dec): one JSON object per line, fast, child loggers (a
logger that adds fields to every line), built-in path redaction, ships its own types
(3) winston: more features (several outputs, formats), slower and more to configure; we
only write to stdout
For the request lines: (a) **our own small middleware** or (b) `pino-http` 11. pino-http's
README doesn't say it supports Express 5, its default request serializer includes all
request headers (so the session cookie), and it doesn't say whether the query string is
logged, so it would need overriding anyway.
**Choice and why:** (2) with (a).
- **Format:** `{"level":"info","time":"<ISO>","msg":…, …fields}`. `level` is a label, not
  pino's number (the `formatters.level` way from pino's own help page). No `pid` or
  `hostname` on every line: Render already shows which instance wrote it.
- **Levels:** `LOG_LEVEL`, default `info`; `silent` in tests, so test output stays clean (a
  test that checks lines gives the logger its own stream). Missed and late reminders, open
  circuits and cache problems are `warn`; failures are `error`.
- **Context without passing it around:** `AsyncLocalStorage` holds the child logger of the
  work in progress (a request, decision 084, or a pg-boss job, with `jobId` and `queue`);
  `getLogger()` returns it, so library code (`email.ts`, `booking-emails.ts`) logs with the
  right ids without new parameters.
- **Never logged:** email addresses (personal data; ids are logged instead, as before),
  passwords, tokens, cookies, auth headers. pino's `redact` replaces `req.headers.cookie`,
  `authorization`, `set-cookie`, `password`, `token` and `email` (top level and one level
  down) with `[Redacted]`. A safety net: the code doesn't log them on purpose.
- **Error messages:** errors go through pino's standard serializer (type, message, stack,
  with the cause's message and stack folded in), then `redactSecrets` removes any
  `scheme://user:pass@…` URL and host names ending in `neon.tech` or `upstash.io`. The same
  function will clean Sentry events (#102).
- **pg-boss `error` events** (e.g. a lost connection) are logged at `error` only, and will
  not be sent to error monitoring (#102): Neon closing idle connections when it suspends
  could raise them, and each would use up the monthly error quota.
- **The `[jobs]`, `[email]`, `[redis]`, `[cache]` prefixes stay** in the messages: decision
  069 says to search Render's logs for "[jobs] reminder missed", and that search still
  works. `lab/` and `scripts/` keep `console`: a person reads their output in a terminal.
- **Exit:** pino buffers stdout and, on `process.exit`, writes what is left synchronously
  (pino registers this for its default destination; a test logs 5,000 lines and exits at
  once, and all 5,000 arrive). So the graceful shutdown (080) needs no extra step.
**Render's log viewer** (render.com/docs/logging, read 2 Dec): it searches log text (plain
text, wildcards, regex) and filters by `level` and `instance`. The docs don't say it parses
JSON lines into fields, or how it decides a line's level. So in Render I search a field as
text, e.g. `"requestId":"3f2c…"`. Limits: 6,000 log lines per instance in any 60 s (more
are dropped); retention is listed for paid workspaces (Hobby: 7 days), not for free. To
check after deploy: whether Render's `level` filter picks up our `"level":"warn"`.
**Trade-off accepted:** JSON is harder to read in a terminal (`npm run dev | npx
pino-pretty` makes it readable, with nothing installed). Redaction by path and by pattern is
best effort: a secret in an unexpected field, or with no recognisable shape, still gets
through. Logs live only in Render, for a short time, with text search only.
**What changes at scale:** logs shipped to a log platform (Grafana Loki, Datadog, Elastic)
that indexes the JSON fields, with longer retention and dashboards; sampling of
high-volume info lines; alerts on log patterns (error rate per route); OpenTelemetry so
logs, traces and metrics share the same ids; a written logging policy (what counts as
personal data, how long logs are kept) for GDPR.

## 084 — Request IDs: our own, never the client's
Date: 2026-12-02 (issue #101)
**Problem:** when a user reports "it said something went wrong", I can't find that request
in the logs: lines from different requests are mixed, and nothing in the answer points to
them.
**Options considered:**
(A) **generate our own id for every request** (`crypto.randomUUID()`) and ignore any
incoming `x-request-id`
(B) reuse an incoming `x-request-id` when it matches a strict pattern, otherwise generate
one: what a service behind a gateway it controls would do
(C) use the platform's id: Render documents an `Rndr-Id` header, but only in the section on
HTTP request logs, which need a Pro workspace (render.com/docs/logging, read 2 Dec); the
docs don't say whether a free service gets it. Vercel adds `x-vercel-id` to requests, but
its docs don't give its format or say it reaches an external rewrite's origin.
**Choice and why:** (A). Vercel's docs don't say an `x-request-id` sent by the browser is
removed, so a browser can send any value through the rewrite: it is user input, and it
would be written into every log line of that request. Nobody can choose our own UUID. If an
`rndr-id` header arrives and looks like an id (letters, digits and `-`, at most 64), it is
logged as a separate `rndrId` field, so our lines can be matched with Render's; it is never
used as our id.
- **Where the id goes:** an `X-Request-Id` header on every response (404s and Stripe
  webhooks included: the middleware runs first); the `requestId` field of every log line
  written during the request (decision 083); the body of a **500** answer,
  `{ error: "Something went wrong", requestId }`, the one case where the user has nothing
  else to quote. 4xx bodies stay `{ error, details? }`: they already say what was wrong,
  and the header has the id. Sentry events get it as a tag (#102).
- **One line per request**, when the answer is sent: method, path **without the query
  string** (it can hold search terms or tokens), status, duration in ms. A successful
  `/health` isn't logged: the wake-up schedule (052) and Docker's health check (077) would
  only add noise. A failing one is.
**Trade-off accepted:** no id is carried over from the browser or from Vercel, so a request
can't be followed from the browser through Vercel to the API under one id; I match by time
and path instead. A random UUID says nothing about the request (no time, no order).
**What changes at scale:** W3C Trace Context (`traceparent`), set by the edge or the first
service and passed to every service the request touches, so one id follows it end to end;
accepted only from our own gateway (stripped from outside traffic); the id shown on the
error page so support can find the request; the id stored in every queued job a request
creates, to follow work across the queue.

## 085 — Start command: `node --import ./dist/instrument.js dist/index.js`, never `npm start`
Date: 2026-12-02 (issue #102)
**Problem:** Render's start command was `npm start`. When Render stopped the old instance,
the graceful shutdown (decision 080) never ran: a restart at 11:03 and a deploy at 11:08
(2 Dec) logged no `[shutdown]` line at all, so requests in progress, the email job being
sent and the database pool were cut off by SIGKILL. With `npm start`, `npm` is the process
Render signals. npm 10.9.2 (`@npmcli/run-script`, `signal-manager.js`) forwards SIGTERM to
its child, but its child is `sh -c "node dist/index.js"`, not node. The evidence shows
SIGTERM never reached our handler; exactly where it stopped (npm, or `sh`) isn't proven.
Sentry adds a second need: with ESM it must be loaded with `node --import` before the app
(Sentry's docs), so the start command has to change anyway.
**Evidence, after changing the command to `node dist/index.js` at 11:08:** restart at 11:10;
the new instance logged "API running" at 11:11:01; the old one logged `SIGTERM: stopping`,
requests, jobs and database `done` at 11:11:06, about 20 ms in all, and exited 0.
**Options considered:**
(A) keep `npm start` and add `exec` to the script so `sh` is replaced by node: still depends
on how npm and `sh` handle signals, which is what failed
(B) **`node` directly**, with `--import ./dist/instrument.js` so Sentry starts first
(C) `node dist/index.js` and load Sentry with a normal first `import` in `index.ts`: works for
our own errors, but Sentry's docs say auto-instrumentation (Express) needs the `--import`
hook in ESM
**Choice and why:** (B), on Render (Start Command), in the Dockerfile's `CMD` and in
`package.json`'s `start` script: one command everywhere. `index.ts` also imports
`./instrument.js` first, as a fallback if someone starts it without `--import`; `instrument.ts`
runs once either way (an ESM module is evaluated once; tested in a child process).
**Why CI didn't catch it:** the `api-docker` job (decision 077) checks that `docker stop`
ends with exit code 0, but the Dockerfile's `CMD` already used `node` directly. CI never
runs Render's start command, which lives in Render's settings, not in the repo.
**Render's docs (read 2 Dec):** during a deploy, SIGTERM goes to the old instance about
60 s after the new one is live; SIGKILL follows after the shutdown delay (default 30 s,
1–300 s). Observed: SIGTERM about 5 s after the new instance was up, not 60 s. A restart is a
deploy of the same commit. Still not explained: `npm start` ran twice about 20 s apart in one
deploy (to check: filter Render's logs by instance).
**Trade-off accepted:** Render's start command is a setting outside the repo, so a change to
`package.json`'s `start` script doesn't reach production by itself; I must change both.
**What changes at scale:** the start command lives in code (`render.yaml`, or the image's
`CMD` with Render running the image), so one review covers it; a deploy check that the
old instance logged its shutdown; an init process (`tini`, `docker --init`) when the app
runs as PID 1 and spawns children.

## 086 — Error monitoring: Sentry, API only, errors only
Date: 2026-12-02 (issue #102)
**Problem:** a 500 in production only shows up if I happen to read Render's logs. Nothing
tells me when an error happens, and a crash can't tell me itself.
**Options considered:**
(A) logs only (decision 083) and look when someone complains
(B) **Sentry, free plan** (`@sentry/node` 11.22.0): groups the same error into one
issue, emails on a new one, 5,000 errors a month (my period: 2 Dec – 1 Jan)
(C) alerts from the logs: needs a log service that Render streams logs to, a second
system to set up, and logs don't group the same error
**Choice and why:** (B). Only error monitoring: no tracing (`tracesSampleRate` not set),
no profiling, no Sentry logs, no session tracking. Org `apra-khanna`, EU data region,
project `tixbook-api`. The web app gets its own project in a later PR.
- **Off by default:** Sentry starts only with `SENTRY_DSN`, and never when
  `NODE_ENV=test` (a DSN in a local `.env` must not make the tests send). Without a DSN the
  API runs as before; every function in `lib/monitoring.ts` does nothing.
- **What reaches Sentry:** a 500 from our error handler (with the `request_id` tag,
  decision 084); an uncaught exception or an unhandled rejection (Sentry's handlers);
  the alerts of decision 088. Not a 4xx: Sentry's Express auto-capture is switched off
  (`shouldHandleError: false`), the error handler decides.
- **Unhandled rejection:** `mode: "strict"`, so the process still ends, as Node does without
  Sentry (Sentry's default, `warn`, would keep a broken process running).
- **Crash vs graceful shutdown (tested in a child process):** on an uncaught exception
  Sentry sends the event, then exits with code 1; our shutdown (080) does not run, as before
  Sentry. On SIGTERM our shutdown runs; its last step is `Sentry.close(2000)`, which sends
  what's queued: requests → jobs → database → monitoring, inside the 25 s deadline.
- **Environment and release:** `SENTRY_ENVIRONMENT`, else `NODE_ENV`; `SENTRY_RELEASE`, else
  `RENDER_GIT_COMMIT` (Render sets it at runtime), so each event shows which commit.
- **Node:** `@sentry/node` 11.22.0's `engines` is `>=20.19.0 <22.0.0 || >=22.12.0 <23.0.0 ||
  >=23.2.0`. Render runs 22.23.5 (decision 054) and I run 22.17.0: both fine. Our own
  `engines` (`>=22.12.0 <25`) still allows 23.0–23.1, which Sentry excludes; not changed
  (no Node update in this PR).
**Trade-off accepted:** a third-party service sees our errors (stack traces, error messages,
the URL path); decision 087 limits what. One more dependency in the start-up path. On a
crash, the event is sent but requests in progress are still cut off.
**What changes at scale:** tracing with a sample rate, release health, source maps uploaded
in CI, an on-call rota with paging instead of email, a paid quota with spike protection.

## 087 — What leaves the server: nothing personal, then scrubbed again
Date: 2026-12-02 (issue #102)
**Problem:** by default an error event can carry request headers (the `session` cookie),
the body (passwords, emails), the query string, the user's IP, local variables and
breadcrumbs (outgoing URLs). Sending any of it to Sentry would leak exactly what the logs
are careful never to write (decision 083).
**Options considered:**
(A) Sentry's defaults
(B) switch collection off in the SDK only
(C) **switch it off in the SDK, and remove it again in `beforeSend`**
**Choice and why:** (C), two layers. v11 removed `sendDefaultPii`; its replacement,
`dataCollection`, collects everything when it isn't set, so every option is set to off:
user info, cookies, headers, bodies, query params, stack-frame variables, database query
data, queues. `httpIntegration` has breadcrumbs, sessions, spans and trace propagation off
(no `sentry-trace` / `baggage` headers added to our calls to Stripe, Resend or Upstash);
`beforeBreadcrumb` drops any other breadcrumb; client reports are off. Then
`scrubEvent` (`beforeSend`, which runs for errors and messages) deletes request headers,
cookies, body, query string and env, cuts the URL at `?`, deletes `user`, `breadcrumbs` and
`server_name`, removes any `cookie` / `authorization` key in `extra` and contexts, and runs
`redactSecrets` (decision 083) on exception values and messages, so a database host or
connection string in an error message is removed. Tested end to end with a real Sentry
client and a fake transport: a request with a cookie, an authorization header, a password
in the body, an email in the query, a user and a breadcrumb sends none of them.
**Still sent (seen in a test event), none of it personal:** the source lines around each
stack frame (Sentry's ContextLines; our own code, which holds no secrets: they come from
environment variables; `captureMessage` alerts carry a stack trace too), the runtime, OS,
CPU, memory and locale of the server, and the list of installed packages with versions.
**Trade-off accepted:** events have less to debug with (no body, no local variables, no
breadcrumbs); the request id (084) links an event to its log lines instead. `scrubEvent`
matches by name, so a new kind of field could slip through until it's added.
**What changes at scale:** Sentry's server-side data scrubbing as a third layer, an
allow-list of fields instead of a deny-list, a data processing agreement and a check of
where the data is stored (here: the EU region).

## 088 — Which errors alert me, and how
Date: 2026-12-02 (issue #102)
**Problem:** Sentry groups errors, but I must still be told about the few things that need
me: a new production error, an email that will never be sent, a reminder that was missed.
Too many emails and I'll stop reading them; the free plan has 5,000 errors a month.
**Options considered:**
(A) Sentry's default alert (every new issue) only
(B) **a fixed message, fingerprint and `alert` tag for each event that isn't an exception,
and one alert rule per kind**
(C) send alert emails from the API through Resend: a second system to keep working
**Choice and why:** (B). `reportAlert` sends a message with a fixed text and fingerprint,
so every occurrence lands in **one** Sentry issue, and a tag the rules can filter on.
Details carry ids only (job, booking, queue), never an email or a name:
- `deadLetter`: "Email job dead-lettered", fingerprint `email-dead-letter`, tag
  `alert:dead-letter`, level error (decision 089)
- `reminderMissed`: "Reminder missed: event already started", `reminder-missed`, level
  warning (from `sendEventReminderEmail`, decision 052)
- `startupCheck`: "Error monitoring check at start-up", `startup-check`, level info
  (decision 090)
**Alert rules to create by hand** (Sentry → Alerts → Create alert → Issues; project
`tixbook-api`; environment `production`; action: email me; the menu names are from
Sentry's docs and may differ slightly in the UI):
1. "API: new production error": when a new issue is created, or a resolved issue
   regresses; filter: the event's tag `alert` is not set; every time.
2. "API: email dead-lettered": when an event is seen (any new event, not only a new
   issue); filter: tag `alert` equals `dead-letter`; at most once every 60 minutes.
3. "API: reminder missed": same, tag `alert` equals `reminder-missed`; at most once every
   24 hours.
If the "event seen" condition isn't on the free plan: use "a new issue is created" plus
"a resolved issue regresses" for 2 and 3, and resolve the issue after dealing with it, so the
next one emails again.
**Trade-off accepted:** a burst of the same alert is one email (the throttle), so I see the
count in Sentry, not in my inbox. An event that is never sent (Sentry down, quota used up)
alerts nobody; the log line is still there.
**What changes at scale:** alerts routed by severity (page for errors, chat for warnings),
SLO-based alerts (error rate) instead of per-event ones, a weekly review of noisy alerts.

## 089 — Dead-letter alerts
Date: 2026-12-02 (issue #102)
**Problem:** a confirmation or reminder email that pg-boss gives up on goes to
`email.dead-letter` (decision 051) and waits there; nobody is told. I need one alert per
given-up job, and the job must still be there to redrive once I've fixed the cause.
**How a job gets there (pg-boss 12.39, read in its source):**
- **(a)** our worker returns `deadletter` for an error a retry can't fix (bad key, refused
  address): pg-boss fails it at once and copies it to the dead letter queue
- **(b)** a failed attempt is retried while `retry_count < retry_limit`; when it fails with
  `retry_count = retry_limit` it is `failed` and copied there. `retry_count` goes up when
  pg-boss hands the job out again after an attempt has started, so it is the number of
  earlier attempts: the email queues (`retryLimit: 5`) give up after attempt 6, whose
  `retryCount` is 5
**Options considered:**
(A) a worker on the dead letter queue that reports each job to Sentry, then completes it
(the first version of this PR)
(B) **no worker on the dead letter queue; the email worker sends the alert at the moment it
gives a job up, on either path**
**Choice and why:** (B). With (A) every reported job is `completed`, and pg-boss's
`redrive()` only moves dead letter jobs that haven't run yet (state before `active`), so it
could never redrive them; completed jobs are also deleted after 7 days
(`deleteAfterSeconds` default). With (B) they stay `created` (waiting), and `redrive()`
works as designed.
- **When:** in `runEmailJob`, after the attempt: result `deadletter` (path a), or `failed`
  with `retryCount >= retryLimit` (path b). Never for an attempt that will be retried. The
  worker gets `retryLimit` with `includeMetadata: true`.
- **What:** `reportAlert(deadLetter)`: the same grouped event either way (decision 088:
  fingerprint `email-dead-letter`, tag `alert:dead-letter`), `extra` = `jobId`, `bookingId`,
  `queue`, `attempts`, `reason` (the stored error name, `redactSecrets` applied); never an
  address. The same fields go into a `warn` log line, with or without Sentry.
- **Kept 30 days:** pg-boss deletes a waiting job once its `keep_until` has passed, which is
  set when it arrives: now + the dead letter queue's `retention_seconds`, default 14 days.
  `retentionSeconds: 30 days` for that queue only (`DEAD_LETTER_QUEUE_OPTIONS`); the email
  queues keep their defaults. Production's dead letter queue was created with pg-boss's
  defaults, so `startJobs` sets it with `updateQueue` on every start (see below).
**What `updateQueue` changes in production:** one row, `pgboss.queue` where
`name = 'email.dead-letter'`: `retention_seconds` 1209600 → 2592000, and `updated_on` = now.
Every other column is kept (`COALESCE` with its own value). Idempotent: each start writes
the same value, only `updated_on` moves. It applies to jobs dead-lettered **after** it:
a job already waiting keeps the deadline it got when it arrived. On a rollback to older
code the row stays at 30 days (the old code never calls `updateQueue`, and only creates a
queue that is missing). Safe: the old code has no worker on that queue either, so the only
difference is that dead letters wait 30 days instead of 14. Undoing it would be one
`UPDATE` of that column.
**Limits found:** the alert is sent from the worker, before pg-boss stores the result. If
the process dies in between, pg-boss expires the attempt and treats it as failed: on the
last attempt the job is dead-lettered with no alert. The same for an attempt that expires
(over 120 s) or a worker that crashes: those reach the dead letter queue without our code.
The send to Sentry is not waited for (no flush): an event can be lost if Sentry is down;
the log line is still written.
**How to find and redrive dead letters:**
1. Read-only first (Neon SQL editor, production branch):
   ```sql
   SELECT id, state, data, source_name, source_id, source_retry_count, source_output,
          created_on, keep_until
   FROM pgboss.job
   WHERE name = 'email.dead-letter'
   ORDER BY created_on DESC
   LIMIT 20;
   ```
   `data` has the `bookingId`, `source_output` the error name, `keep_until` when pg-boss
   will delete it. Check the booking (still CONFIRMED?) and fix the cause (key, sender,
   allow-list) before redriving.
2. Then pg-boss's own function, which needs a running pg-boss on the production database:
   `await boss.previewRedrive('email.dead-letter', { ids: [...] })` to see where they would
   go, then `await boss.redrive('email.dead-letter', { ids: [...] })`, which returns how
   many it moved. Each becomes a new job in its source queue, with that queue's retry
   settings, and leaves the dead letter queue; if it fails again it comes back, with a
   new alert. The email worker reads the booking fresh (a refunded booking gets nothing),
   and the idempotency key (`booking-confirmed/<bookingId>`, or the reminder's) stops a
   second send within 24 hours (Resend remembers keys for 24 hours). Render's free plan has
   no Shell, so there is no place to run this yet without the production connection
   string on my laptop: still open.
**Tests:** an alert once on path (a), once on path (b), never for attempts 1 to 5 or one
that worked; with real pg-boss, the job is `created` in the dead letter queue afterwards,
kept 30 days, and `redrive({ ids })` moves it back and it is sent; the same grouped event
through a real Sentry client for both paths.
**Trade-off accepted:** the gaps above (expiry and crashes give no alert); redriving needs
code run against production.
**What changes at scale:** an admin page or CLI to list, preview and redrive dead letters
with an audit trail; an alert on the dead letter queue's size (pg-boss's
`warningQueueSize`), which also covers jobs that arrive without our code.

## 090 — `SENTRY_VERIFY`: one check event in production, then removed
Date: 2026-12-02 (issue #102)
**Problem:** after setting `SENTRY_DSN` on Render, I need to see one event arrive with the
right environment and release, without breaking anything on purpose in production.
**Options considered:**
(A) a public `/debug-sentry` route that throws: anyone could call it and use up the quota
(B) a route behind auth or a secret: more code that stays forever
(C) **an env var read at start-up:** with `SENTRY_VERIFY` set, the API sends one info
event ("Error monitoring check at start-up", tag `alert:startup-check`) after it starts
**Choice and why:** (C). No route, nothing a visitor can trigger. Steps: set
`SENTRY_VERIFY=1` on Render (that redeploys), check the event in Sentry (environment
`production`, release = the commit), then delete the variable (another deploy). Tested:
with it, one event; without it, none.
**Trade-off accepted:** each start sends one event while the variable is set, and Render
may start the API more than once (deploys, wake-ups): a few events, all in one issue. It
needs two deploys.
**What changes at scale:** a synthetic check after each deploy in a staging environment, and
release health in Sentry instead of a manual look.

## 091 — Waitlist: not built yet
Date: 2026-12-16 (issue #113)
**Problem:** when the last seats are on a 5-minute hold (decision 008), the event shows "Sold
out". If a hold runs out unpaid, its seats count as free again at once (decisions 005, 035),
but the people who saw "Sold out" have left and nobody tells them.
**Options considered:**
(A) honest UI: "Sold out for now: N seats on hold, check back in a few minutes". Needs a
small API change: the public event returns only `seatsLeft`; the held count goes only to the
organiser (decision 048)
(B) a waitlist that emails everyone when a seat comes back
(C) **a waitlist where the first person gets their own hold (e.g. 15 minutes) and an email**
**Choice and why:** nothing is built yet. (A) first: small, and it fixes the misleading
message. Then (C). Not (B): many people race for one seat, and most are disappointed again.
**How (C) would work:**
- **A job per hold:** creating a hold also saves a pg-boss job with `startAfter` =
  `holdExpiresAt`, in the same transaction (as reminders do when a booking is confirmed).
- **What the job does:** takes the event row lock (decision 034), counts free seats with
  `takenWhere`, and gives the first person waiting a real hold, with their email job in the
  same transaction. If the hold was paid, its seats still count as taken: nothing to offer.
- **Safe to run twice:** the new hold counts as taken, so a second run can't offer the same
  seats again. It must not depend on changing HELD to EXPIRED: `expireHolds` may have done
  that already, and the job would then skip the queue.
- **The offer needs a job too:** the 15-minute hold gets its own, so an unpaid offer moves
  on to the next person.
- **New visitors can't jump the queue:** a run-out hold is free before its job runs (workers
  check every 5 s, later if the API is asleep). So `holdSeats` must also check, under the
  same lock, whether anyone is waiting.
- **Other ways seats come back:** today only the organiser raising `seatLimit`
  (`PATCH /events/:id`), which must trigger the queue too. Refunds free nothing (the refunded
  booking had already lost its seats) and paid bookings can't be cancelled; if that is added,
  it must trigger the queue as well.
- **Late payments (adds a step to decision 041):** under the event lock, offer free seats to
  the queue first, then confirm the late payer if enough seats are left; refund only if not.
**Trade-off accepted:** until (A) is built, the page still says only "Sold out". With (C):
- seats are blocked longer: 5 minutes, then 15 for each person who doesn't pay
- fair to the queue, but a late payer is refunded when the queue takes the seats they would
  have got today
- Render sleeps after 15 idle minutes, so the job that ends a 15-minute offer can run late
  (the same cause as decision 069); a job 5 minutes after a hold normally runs on time
- until there is a Resend domain, only allow-listed addresses get the email (decision 049),
  so most people would lose their offer without knowing
- more moving parts: a waitlist table, a queue, and its own alert when the job is given up
  (decision 089 covers only the email jobs)
**Open questions (not decided):**
- the first person wants 2 seats but only 1 is free
- free events skip the hold today (decision 036), so (C) needs a rule for them: a free
  booking must not jump the queue
**What changes at scale:** an always-on API, so offers end on time; a real email domain;
metrics for how many offers are paid, to tune the 15 minutes.
