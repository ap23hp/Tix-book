import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
} from "@jest/globals";
import type { PgBoss } from "pg-boss";
import { prisma } from "../lib/prisma.js";
import { newReference } from "../lib/bookings.js";
import { emailGateway, EmailSendError } from "../lib/email.js";
import { sendBookingConfirmedEmail } from "../lib/booking-emails.js";
import {
  createQueues,
  DEAD_LETTER_QUEUE_OPTIONS,
  type DeadLetterDeps,
  enqueueBookingConfirmedEmail,
  QUEUES,
  runEmailJob,
  startDeadLetterWorker,
  startJobs,
  startWorker,
  stopJobs,
} from "../lib/jobs.js";
import { FakeEmailSender } from "./fake-email-sender.js";
import { deleteEmailJobsFor, emailJobsFor } from "./job-helpers.js";

const runId = Date.now();
const PREFIX = "jobs-test-";
const ATTENDEE_EMAIL = `${PREFIX}attendee-${runId}@example.com`;

let boss: PgBoss;
let eventId = "";
let userId = "";

async function makeBooking(status: "CONFIRMED" | "REFUNDED" = "CONFIRMED") {
  return prisma.booking.create({
    data: {
      eventId,
      userId,
      seats: 2,
      status,
      unitPricePence: 1500,
      reference: newReference(),
      idempotencyKey: randomUUID(),
    },
  });
}

beforeAll(async () => {
  boss = await startJobs();
  const organiser = await prisma.user.create({
    data: {
      name: "Jobs organiser",
      email: `${PREFIX}organiser-${runId}@example.com`,
      role: "ORGANISER",
    },
  });
  const attendee = await prisma.user.create({
    data: { name: "Jobs attendee", email: ATTENDEE_EMAIL, role: "ATTENDEE" },
  });
  userId = attendee.id;
  const event = await prisma.event.create({
    data: {
      title: "Jobs test event",
      description: "For the jobs tests",
      category: "Tech",
      format: "IN_PERSON",
      status: "PUBLISHED",
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
      endsAt: new Date(Date.now() + 7 * 24 * 60 * 60_000 + 2 * 60 * 60_000),
      timezone: "Europe/London",
      venueName: "The Hall",
      venueAddress: "1 High St, London",
      pricePence: 1500,
      seatLimit: 50,
      organiserId: organiser.id,
    },
  });
  eventId = event.id;
});

afterEach(() => {
  emailGateway.sender = undefined;
  delete process.env.EMAIL_SANDBOX_ALLOWLIST;
});

afterAll(async () => {
  await deleteEmailJobsFor({ eventId });
  await stopJobs();
  await prisma.booking.deleteMany({ where: { eventId } });
  await prisma.event.deleteMany({ where: { id: eventId } });
  await prisma.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
  await prisma.$disconnect();
});

describe("saving a job in the booking's transaction", () => {
  it("a rolled-back transaction leaves no job behind", async () => {
    const booking = await makeBooking();
    await expect(
      prisma.$transaction(async (tx) => {
        await enqueueBookingConfirmedEmail(tx, booking.id);
        throw new Error("something later in the transaction failed");
      }),
    ).rejects.toThrow("something later");
    expect(await emailJobsFor(booking.id)).toHaveLength(0);
  });

  it("a committed transaction leaves exactly one job", async () => {
    const booking = await makeBooking();
    await prisma.$transaction(async (tx) => {
      await enqueueBookingConfirmedEmail(tx, booking.id);
    });
    const jobs = await emailJobsFor(booking.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.data).toEqual({ bookingId: booking.id });
  });
});

describe("the confirmation email", () => {
  it("is sent to the attendee with one idempotency key per booking", async () => {
    const fake = new FakeEmailSender();
    emailGateway.sender = fake;
    process.env.EMAIL_SANDBOX_ALLOWLIST = ATTENDEE_EMAIL;
    const booking = await makeBooking();

    expect(await sendBookingConfirmedEmail(booking.id)).toEqual({
      status: "sent",
      id: "fake-1",
    });
    const [message] = fake.sent;
    expect(message!.to).toBe(ATTENDEE_EMAIL);
    expect(message!.idempotencyKey).toBe(`booking-confirmed/${booking.id}`);
    expect(message!.subject).toBe("Booking confirmed: Jobs test event");
    expect(message!.text).toContain(booking.reference);
  });

  it("is skipped (not failed) outside the sandbox allowlist", async () => {
    const fake = new FakeEmailSender();
    emailGateway.sender = fake;
    process.env.EMAIL_SANDBOX_ALLOWLIST = "someone-else@example.com";
    const booking = await makeBooking();
    expect(await sendBookingConfirmedEmail(booking.id)).toEqual({
      status: "skipped",
      reason: "sandbox",
    });
    expect(fake.sent).toHaveLength(0);
  });

  it("isn't sent for a booking refunded before the job ran, or deleted", async () => {
    const fake = new FakeEmailSender();
    emailGateway.sender = fake;
    process.env.EMAIL_SANDBOX_ALLOWLIST = "*";
    const refunded = await makeBooking("REFUNDED");
    expect(await sendBookingConfirmedEmail(refunded.id)).toEqual({
      status: "skipped",
      reason: "not confirmed",
    });
    expect(await sendBookingConfirmedEmail(randomUUID())).toEqual({
      status: "skipped",
      reason: "booking not found",
    });
    expect(fake.sent).toHaveLength(0);
  });
});

describe("what a job's result means to the queue", () => {
  const job = { id: "job-1", data: { bookingId: "b-1" } };

  it("sent or skipped → completed", async () => {
    const result = await runEmailJob(job, async () => ({
      status: "skipped",
      reason: "sandbox",
    }));
    expect(result).toEqual({
      id: "job-1",
      status: "completed",
      output: { status: "skipped", reason: "sandbox" },
    });
  });

  it("an error a retry can fix → failed (pg-boss retries it)", async () => {
    const result = await runEmailJob(job, async () => {
      throw new EmailSendError("Resend answered 503 service_unavailable", true);
    });
    expect(result.status).toBe("failed");
  });

  it("an error a retry can't fix → straight to the dead letter queue", async () => {
    const result = await runEmailJob(job, async () => {
      throw new EmailSendError("Resend answered 403 validation_error", false);
    });
    expect(result).toEqual({
      id: "job-1",
      status: "deadletter",
      output: { error: "Resend answered 403 validation_error" },
    });
  });

  it("anything else → failed, with no details stored on the job", async () => {
    const result = await runEmailJob(job, async () => {
      throw new Error("connection to secret-host.example failed");
    });
    expect(result).toEqual({
      id: "job-1",
      status: "failed",
      output: { error: "unexpected error" },
    });
  });
});

// A real worker on real pg-boss queues (in the test schema), with short
// retry delays and a fake send that fails on purpose.
describe("retries and the dead letter queue (real worker)", () => {
  const queues: { main: string; deadLetter: string }[] = [];

  async function setUp(label: string, send: () => Promise<unknown>) {
    const names = {
      main: `test-${label}-${runId}`,
      deadLetter: `test-${label}-dlq-${runId}`,
    };
    queues.push(names);
    // Backoff on, like production, but starting at 1 s and capped at 2 s,
    // so the test takes seconds, not minutes
    await createQueues(boss, names, {
      retryLimit: 2,
      retryDelay: 1,
      retryBackoff: true,
      retryDelayMax: 2,
    });
    const workerId = await startWorker(
      boss,
      names.main,
      (job) => runEmailJob(job, send),
      0.5,
    );
    return { names, workerId };
  }

  // Polls until check() is true or the time runs out
  async function waitFor(check: () => Promise<boolean>, ms = 20_000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("timed out waiting");
  }

  afterAll(async () => {
    for (const { main, deadLetter } of queues) {
      await boss.offWork(main);
      await boss.deleteQueue(main);
      await boss.deleteQueue(deadLetter);
    }
  });

  it("a job that keeps failing is tried 3 times, then dead-lettered", async () => {
    let tries = 0;
    const { names } = await setUp("retry", async () => {
      tries++;
      throw new EmailSendError("Resend answered 503", true);
    });
    const jobId = await boss.send(names.main, { bookingId: "b-retry" });

    await waitFor(
      async () => (await boss.findJobs(names.deadLetter)).length > 0,
    );
    // 1 try + retryLimit 2
    expect(tries).toBe(3);
    const [failed] = await boss.findJobs(names.main, { id: jobId! });
    expect(failed!.state).toBe("failed");
    expect(failed!.retryCount).toBe(2);
    const [dead] = await boss.findJobs(names.deadLetter);
    expect(dead!.data).toEqual({ bookingId: "b-retry" });
  }, 30_000);

  it("a permanent error skips the retries", async () => {
    let tries = 0;
    const { names } = await setUp("permanent", async () => {
      tries++;
      throw new EmailSendError("Resend answered 401", false);
    });
    await boss.send(names.main, { bookingId: "b-permanent" });

    await waitFor(
      async () => (await boss.findJobs(names.deadLetter)).length > 0,
    );
    expect(tries).toBe(1);
  }, 30_000);

  it("a job that fails once and then works ends up completed", async () => {
    let tries = 0;
    const { names } = await setUp("recover", async () => {
      tries++;
      if (tries === 1) throw new EmailSendError("Resend timed out", true);
      return { status: "sent", id: "fake" };
    });
    const jobId = await boss.send(names.main, { bookingId: "b-recover" });

    await waitFor(async () => {
      const [job] = await boss.findJobs(names.main, { id: jobId! });
      return job?.state === "completed";
    });
    expect(tries).toBe(2);
    expect(await boss.findJobs(names.deadLetter)).toHaveLength(0);
  }, 30_000);

  it("a dead-lettered job can be redriven, and then succeeds", async () => {
    // Fails permanently the first time (e.g. a bad API key), works once
    // the problem is fixed
    let tries = 0;
    const { names } = await setUp("redrive", async () => {
      tries++;
      if (tries === 1) throw new EmailSendError("Resend answered 401", false);
      return { status: "sent", id: "fake" };
    });
    await boss.send(names.main, { bookingId: "b-redrive" });
    await waitFor(
      async () => (await boss.findJobs(names.deadLetter)).length > 0,
    );

    // After fixing the cause: move dead-lettered jobs back to their queue
    const moved = await boss.redrive(names.deadLetter);
    expect(moved).toBe(1);
    await waitFor(async () => {
      const jobs = await boss.findJobs(names.main, {
        data: { bookingId: "b-redrive" },
      });
      return jobs.some((job) => job.state === "completed");
    });
    expect(tries).toBe(2);
  }, 30_000);
});

it("the real queues exist with retries, backoff and a dead letter queue", async () => {
  const queue = await boss.getQueue(QUEUES.bookingConfirmed);
  expect(queue).toMatchObject({
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    deadLetter: QUEUES.deadLetter,
  });
});

it("the dead letter queue retries at most 3 times, keeps jobs 30 days, has no dead letter queue itself", async () => {
  const queue = await boss.getQueue(QUEUES.deadLetter);
  expect(queue).toMatchObject({
    retryLimit: 3,
    retryDelay: 60,
    retryBackoff: true,
    deleteAfterSeconds: 30 * 24 * 60 * 60,
  });
  expect(queue?.deadLetter ?? null).toBeNull();
  expect(DEAD_LETTER_QUEUE_OPTIONS.retryLimit).toBe(3);
});

// The real dead letter queue (in the test schema) and its real worker, fed
// by a test queue whose jobs fail permanently. Reports go to a fake.
describe("the dead letter worker (real pg-boss)", () => {
  const source = `test-dlw-${runId}`;
  const dlqJobIds: string[] = [];

  beforeAll(async () => {
    await createQueues(boss, { main: source, deadLetter: QUEUES.deadLetter });
    await startWorker(
      boss,
      source,
      (job) =>
        runEmailJob(job, async () => {
          throw new EmailSendError("Resend answered 401", false);
        }),
      0.5,
    );
  });
  afterAll(async () => {
    await boss.offWork(source);
    await boss.offWork(QUEUES.deadLetter);
    if (dlqJobIds.length) await boss.deleteJob(QUEUES.deadLetter, dlqJobIds);
    await boss.deleteQueue(source);
  });

  async function deadLetterFor(bookingId: string) {
    await boss.send(source, { bookingId });
    let found: { id: string } | undefined;
    const end = Date.now() + 20_000;
    while (!found && Date.now() < end) {
      [found] = await boss.findJobs(QUEUES.deadLetter, { data: { bookingId } });
      if (!found) await new Promise((r) => setTimeout(r, 250));
    }
    if (!found) throw new Error("not dead-lettered in time");
    dlqJobIds.push(found.id);
    return found.id;
  }

  async function stateOf(id: string, wanted: string) {
    const end = Date.now() + 20_000;
    while (Date.now() < end) {
      const [job] = await boss.findJobs(QUEUES.deadLetter, { id });
      if (job?.state === wanted) return job;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`job never reached ${wanted}`);
  }

  it("reports where the job came from, then completes it", async () => {
    const reports: Record<string, unknown>[] = [];
    const deps: DeadLetterDeps = {
      monitoringOn: () => true,
      report: (_alert, details) => void reports.push(details ?? {}),
      flush: async () => true,
    };
    const id = await deadLetterFor(`b-dlw-ok-${runId}`);
    await startDeadLetterWorker(boss, deps, 0.5);

    await stateOf(id, "completed");
    await boss.offWork(QUEUES.deadLetter);
    expect(reports).toContainEqual(
      expect.objectContaining({
        deadLetterJobId: id,
        bookingId: `b-dlw-ok-${runId}`,
        sourceQueue: source,
        reason: "Resend answered 401",
      }),
    );
  }, 40_000);

  it("leaves the job to be retried when the report can't be flushed", async () => {
    let flushes = 0;
    const deps: DeadLetterDeps = {
      monitoringOn: () => true,
      report: () => {},
      flush: async () => {
        flushes++;
        return false;
      },
    };
    const id = await deadLetterFor(`b-dlw-fail-${runId}`);
    await startDeadLetterWorker(boss, deps, 0.5);

    // "retry": pg-boss will run it again (in about a minute). Its
    // retryCount only goes up when it is picked up again, so it's still 0.
    const job = await stateOf(id, "retry");
    await boss.offWork(QUEUES.deadLetter);
    expect(flushes).toBe(1);
    expect(JSON.stringify(job)).toContain("will retry");
  }, 40_000);

  // The SQL that decision 089 tells me to run by hand in production, run
  // here on the test schema exactly as written (only the schema and the id
  // are swapped in), so the documented procedure is known to work.
  it("the documented re-send SQL puts a finished dead letter back in its queue", async () => {
    const bookingId = `b-dlw-resend-${runId}`;
    const id = await deadLetterFor(bookingId);
    const deps: DeadLetterDeps = {
      monitoringOn: () => false,
      report: () => {},
      flush: async () => true,
    };
    await startDeadLetterWorker(boss, deps, 0.5);
    await stateOf(id, "completed");
    await boss.offWork(QUEUES.deadLetter);

    const template = readFileSync(
      new URL("../../scripts/resend-dead-letter.sql", import.meta.url),
      "utf8",
    );
    const resend = (jobId: string) =>
      prisma.$queryRawUnsafe<{ name: string; data: unknown }[]>(
        template
          .replaceAll("pgboss.", "pgboss_test.") // the tests' schema
          .replace("'DEAD-LETTER-JOB-ID'", `'${jobId}'`),
      );

    const rows = await resend(id);
    expect(rows).toEqual([
      expect.objectContaining({ name: source, data: { bookingId } }),
    ]);

    // The source queue's worker really runs it: it fails again (this
    // queue's worker always gets a 401), so a second dead letter appears
    let copies: { id: string; state: string }[] = [];
    const end = Date.now() + 20_000;
    while (copies.length < 2 && Date.now() < end) {
      copies = await boss.findJobs(QUEUES.deadLetter, { data: { bookingId } });
      if (copies.length < 2) await new Promise((r) => setTimeout(r, 250));
    }
    const second = copies.find((c) => c.id !== id);
    if (second) dlqJobIds.push(second.id);
    expect(second).toBeDefined();

    // A dead letter that hasn't been handled yet is never re-sent
    expect(await resend(second?.id ?? randomUUID())).toEqual([]);
  }, 60_000);
});
