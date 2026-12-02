import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import { prisma } from "../lib/prisma.js";
import { holdSeatsOptimistic } from "../lab/optimistic-booking.js";
import { lockEvent } from "../lib/bookings.js";
import { POOL_OPTIONS } from "../lib/prisma.js";

// Phase 4b lab: the optimistic version must be just as safe as the
// pessimistic one the API uses (decision 034, compared in decision 038).

const runId = Date.now();
const PREFIX = "lab-test-";
let organiserId = "";
let userId = "";

async function makeEvent(seatLimit: number) {
  return prisma.event.create({
    data: {
      title: "Locking lab event",
      description: "Created by a test",
      category: "Music",
      format: "ONLINE",
      meetingLink: "https://example.com/meet",
      status: "PUBLISHED",
      startsAt: new Date("2031-12-01T19:00:00Z"),
      endsAt: new Date("2031-12-01T21:00:00Z"),
      timezone: "Europe/London",
      pricePence: 1000,
      seatLimit,
      organiserId,
    },
  });
}

async function takenSeats(eventId: string) {
  const sum = await prisma.booking.aggregate({
    where: { eventId, status: { in: ["HELD", "CONFIRMED"] } },
    _sum: { seats: true },
  });
  return sum._sum.seats ?? 0;
}

beforeAll(async () => {
  organiserId = (
    await prisma.user.create({
      data: {
        name: "Lab organiser",
        email: `${PREFIX}organiser-${runId}@example.com`,
        role: "ORGANISER",
      },
    })
  ).id;
  userId = (
    await prisma.user.create({
      data: {
        name: "Lab attendee",
        email: `${PREFIX}attendee-${runId}@example.com`,
        role: "ATTENDEE",
      },
    })
  ).id;
});

afterAll(async () => {
  await prisma.booking.deleteMany({
    where: { event: { organiser: { email: { startsWith: PREFIX } } } },
  });
  await prisma.event.deleteMany({
    where: { organiser: { email: { startsWith: PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
  await prisma.$disconnect();
});

describe("Optimistic locking (lab)", () => {
  it("books when nobody else is booking (first attempt)", async () => {
    const event = await makeEvent(5);
    const { booking, attempts } = await holdSeatsOptimistic({
      eventId: event.id,
      userId,
      seats: 2,
    });
    expect(booking.status).toBe("HELD");
    expect(attempts).toBe(1);
  });

  it("never oversells: 15 simultaneous requests for 5 seats", async () => {
    const event = await makeEvent(5);

    // Contention on purpose, not by luck: the first transactions to read
    // all wait here until each has read the same version, then they write
    // together, so all but one MUST hit a version conflict and retry. On a
    // fast local database (CI) they otherwise ran one after another and
    // never conflicted. Sized to the pool: only that many transactions can
    // be open at once (decision 070), so waiting for more would hang.
    const together = barrier(POOL_OPTIONS.max);
    let retried = 0; // requests that needed more than one attempt
    const afterRead = async (attempt: number) => {
      if (attempt === 2) retried += 1;
      await together();
    };

    const results = await Promise.allSettled(
      Array.from({ length: 15 }, () =>
        holdSeatsOptimistic(
          { eventId: event.id, userId, seats: 1 },
          { afterRead },
        ),
      ),
    );

    const booked = results.filter((r) => r.status === "fulfilled");
    expect(booked).toHaveLength(5);
    expect(await takenSeats(event.id)).toBe(5);

    // The losers were refused as sold out, not left hanging
    for (const r of results) {
      if (r.status === "rejected") {
        expect((r.reason as { status?: number }).status).toBe(409);
      }
    }

    // Under contention, requests needed more than one attempt: of the
    // transactions that read together, only one could write, so every other
    // one conflicted and tried again. Counted on all requests, because a
    // retried request can still end up "sold out": the requests queued for
    // a connection get it before the retries come back from their wait.
    expect(retried).toBeGreaterThanOrEqual(POOL_OPTIONS.max - 1);
  });

  it("a request that loses a version conflict tries again and books", async () => {
    const event = await makeEvent(5);
    // Both read the same version before either writes: one wins, the
    // other's write matches no row, so it must retry, and there are seats
    const afterRead = barrier(2);

    const results = await Promise.all(
      Array.from({ length: 2 }, () =>
        holdSeatsOptimistic(
          { eventId: event.id, userId, seats: 1 },
          { afterRead },
        ),
      ),
    );

    expect(results.map((r) => r.attempts).sort()).toEqual([1, 2]);
    expect(await takenSeats(event.id)).toBe(2);
  });
});

// The first `size` callers wait until all of them have arrived, then all go
// on together; later callers (and retries) pass straight through. A safety
// limit lets a broken setup fail the test instead of hanging it.
function barrier(size: number) {
  let arrived = 0;
  let release!: () => void;
  const allArrived = new Promise<void>((resolve) => (release = resolve));
  return async () => {
    if (arrived >= size) return;
    arrived += 1;
    if (arrived === size) release();
    await waitAtMost(allArrived, 8_000);
  };
}

// Waits for `promise`, but at most `ms`. The timer is always cleared: a
// pending one keeps Jest's worker alive after its last test, and when the
// whole run ends first (CI's short runs), Jest force-kills the worker and
// prints "A worker process has failed to exit gracefully" (issue #97).
async function waitAtMost(promise: Promise<unknown>, ms: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      promise,
      new Promise((resolve) => (timer = setTimeout(resolve, ms))),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe("Deadlock (caused on purpose)", () => {
  // Two transactions, each locks one event, waits until the other has its
  // first lock too, then asks for the other event's lock.
  // waitForOther: hold the first lock until the other transaction holds its
  // first lock too (needed to cause the deadlock: starting a transaction
  // over the network takes a while, so without waiting one simply finishes
  // before the other begins).
  async function lockBoth(
    firstOrder: [string, string],
    secondOrder: [string, string],
    waitForOther: boolean,
  ) {
    let holding = 0;
    let bothHolding!: () => void;
    const ready = new Promise<void>((resolve) => (bothHolding = resolve));

    const run = ([first, second]: [string, string]) =>
      prisma.$transaction(
        async (tx) => {
          await lockEvent(tx, first);
          holding += 1;
          if (holding === 2) bothHolding();
          if (waitForOther) {
            // Safety limit so a broken test fails instead of hanging
            await waitAtMost(ready, 8_000);
          }
          await lockEvent(tx, second);
          return "finished";
        },
        { maxWait: 10_000, timeout: 20_000 },
      );

    return Promise.allSettled([run(firstOrder), run(secondOrder)]);
  }

  it("opposite order: Postgres detects the deadlock and cancels one transaction", async () => {
    const a = await makeEvent(5);
    const b = await makeEvent(5);

    const results = await lockBoth([a.id, b.id], [b.id, a.id], true);

    const finished = results.filter((r) => r.status === "fulfilled");
    const cancelled = results.filter((r) => r.status === "rejected");
    expect(finished).toHaveLength(1);
    expect(cancelled).toHaveLength(1);
    expect(String((cancelled[0] as PromiseRejectedResult).reason)).toMatch(
      /deadlock/i,
    );
  });

  it("same order (sorted ids): no deadlock, both finish", async () => {
    const a = await makeEvent(5);
    const b = await makeEvent(5);
    const sorted = [a.id, b.id].sort() as [string, string];

    const results = await lockBoth(sorted, sorted, false);

    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  });
});
