import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from "@jest/globals";
import { execFile } from "node:child_process";
import express from "express";
import request from "supertest";
import * as Sentry from "@sentry/node";
import type { ErrorEvent } from "@sentry/node";
import { errorHandler } from "../app.js";
import { HttpError } from "../lib/errors.js";
import { EmailSendError } from "../lib/email.js";
import { QUEUES, runEmailJob } from "../lib/jobs.js";
import {
  ALERTS,
  captureServerError,
  isMonitoringOn,
  monitoringOptions,
  reportAlert,
  scrubEvent,
  sendStartupCheck,
} from "../lib/monitoring.js";
import { requestContext } from "../middleware/request-context.js";
import { fakeTransport, type SentEvent } from "./fixtures/fake-transport.js";

// Error monitoring (decisions 085–090). No network: a real Sentry client
// with our options, whose transport hands each event to an array.

const FAKE_DSN = "https://public@example.invalid/1";

// A secret inside an error message. Kept up here on purpose: Sentry sends
// the source lines around each stack frame (code, not data), so a literal
// next to the call would show up in those lines, not in the scrubbed data.
const SECRET_IN_MESSAGE =
  "Resend rejected the address: postgresql://u:s3cret@h/db";

describe("when Sentry is off (no SENTRY_DSN, tests, CI)", () => {
  it("has no options without a DSN, or in a test run even with one", () => {
    expect(monitoringOptions({ NODE_ENV: "production" })).toBeNull();
    expect(
      monitoringOptions({ SENTRY_DSN: "  ", NODE_ENV: "production" }),
    ).toBeNull();
    expect(
      monitoringOptions({ SENTRY_DSN: FAKE_DSN, NODE_ENV: "test" }),
    ).toBeNull();
  });

  it("is not running, and the capture functions do nothing", async () => {
    expect(isMonitoringOn()).toBe(false);
    captureServerError(new Error("x"), "id");
    reportAlert(ALERTS.deadLetter);
    expect(sendStartupCheck({ SENTRY_VERIFY: "1" })).toBe(false);
    expect(Sentry.lastEventId()).toBeUndefined();
  });

  it("a given-up email job is still dead-lettered without Sentry", async () => {
    const result = await runEmailJob(emailJob(0), async () => {
      throw new EmailSendError("Resend answered 401", false);
    });
    expect(result.status).toBe("deadletter");
    expect(Sentry.lastEventId()).toBeUndefined();
  });
});

describe("options", () => {
  const options = monitoringOptions({
    SENTRY_DSN: FAKE_DSN,
    NODE_ENV: "production",
    RENDER_GIT_COMMIT: "abc123",
  });

  it("environment from SENTRY_ENVIRONMENT, else NODE_ENV; release from Render's commit", () => {
    expect(options?.environment).toBe("production");
    expect(options?.release).toBe("abc123");
    const staging = monitoringOptions({
      SENTRY_DSN: FAKE_DSN,
      NODE_ENV: "production",
      SENTRY_ENVIRONMENT: "staging",
      SENTRY_RELEASE: "v1",
      RENDER_GIT_COMMIT: "abc123",
    });
    expect(staging?.environment).toBe("staging");
    expect(staging?.release).toBe("v1");
  });

  it("errors only: no tracing, profiling or client reports; no personal data collected", () => {
    expect(options).not.toHaveProperty("tracesSampleRate");
    expect(options).not.toHaveProperty("tracesSampler");
    expect(options).not.toHaveProperty("profileSessionSampleRate");
    expect(options?.sendClientReports).toBe(false);
    expect(options?.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
    const names = (options?.integrations as { name: string }[]).map(
      (i) => i.name,
    );
    expect(names).toEqual(
      expect.arrayContaining(["Http", "Express", "OnUnhandledRejection"]),
    );
  });
});

describe("scrubEvent on its own", () => {
  it("removes request data, user, breadcrumbs and secrets; keeps the rest", () => {
    const event = scrubEvent({
      type: undefined,
      message: "at redis://default:pw@fine-cat-1.upstash.io:6379",
      request: {
        url: "https://x.test/a?b=c",
        headers: { cookie: "c" },
        cookies: { session: "s" },
        data: "body",
        query_string: "b=c",
      },
      user: { id: "u1" },
      breadcrumbs: [{ message: "m" }],
      server_name: "srv-123",
      tags: { request_id: "r1" },
    });
    expect(event).toEqual({
      type: undefined,
      message: "at redis://[redacted]",
      request: { url: "https://x.test/a" },
      tags: { request_id: "r1" },
    });
  });
});

describe("with Sentry running (fake transport)", () => {
  const sent: SentEvent[] = [];

  beforeAll(() => {
    const options = monitoringOptions({
      SENTRY_DSN: FAKE_DSN,
      NODE_ENV: "production",
      RENDER_GIT_COMMIT: "abc123",
    });
    Sentry.init({ ...options, transport: fakeTransport((e) => sent.push(e)) });
  });
  afterAll(async () => {
    await Sentry.close(1000);
  });
  beforeEach(() => {
    sent.length = 0;
  });

  it("nothing personal or secret leaves: headers, cookies, body, query, user, breadcrumbs", async () => {
    Sentry.captureEvent({
      message:
        "failed at postgresql://app:s3cret@ep-x-1.eu-central-1.aws.neon.tech/db",
      exception: {
        values: [
          {
            type: "Error",
            value:
              "Can't reach database server at `ep-x-1.eu-central-1.aws.neon.tech:5432`",
          },
        ],
      },
      request: {
        url: "https://tixbook-api.onrender.com/api/v1/bookings?token=abc",
        method: "POST",
        headers: {
          cookie: "session=secret-session",
          authorization: "Bearer secret-bearer",
          "set-cookie": "session=secret-session",
        },
        cookies: { session: "secret-session" },
        query_string: "token=abc",
        data: { email: "someone@example.com", password: "hunter2" },
      },
      user: { email: "someone@example.com", ip_address: "1.2.3.4" },
      breadcrumbs: [{ message: "GET https://api.resend.com/emails?key=k" }],
      extra: { authorization: "Bearer secret-bearer", bookingId: "b1" },
      contexts: { response: { headers: { "set-cookie": "x" }, Cookie: "y" } },
    });
    await Sentry.flush(1000);

    expect(sent).toHaveLength(1);
    const text = JSON.stringify(sent[0]);
    for (const secret of [
      "secret-session",
      "secret-bearer",
      "someone@example.com",
      "hunter2",
      "1.2.3.4",
      "token=abc",
      "s3cret",
      "neon.tech",
      "resend.com",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(sent[0]?.request).toEqual({
      url: "https://tixbook-api.onrender.com/api/v1/bookings",
      method: "POST",
    });
    expect(sent[0]?.extra).toEqual({ bookingId: "b1" });
    expect(sent[0]).not.toHaveProperty("server_name");
    expect(sent[0]).toMatchObject({
      environment: "production",
      release: "abc123",
    });
  });

  function appWith() {
    const small = express();
    small.use(requestContext());
    small.use(express.json());
    small.post("/bug", () => {
      throw new Error("bug in a route");
    });
    small.get("/bad", () => {
      throw new HttpError(400, "Bad input");
    });
    small.get("/missing", () => {
      throw new HttpError(404, "Not found");
    });
    small.use(errorHandler);
    return small;
  }

  it("a 500 is sent once, tagged with its request id; 4xx answers are not sent", async () => {
    const small = appWith();
    await request(small).get("/bad");
    await request(small).get("/missing");
    const response = await request(small)
      .post("/bug?search=private")
      .set("Cookie", "session=secret-session")
      .set("Authorization", "Bearer secret-bearer")
      .send({ email: "someone@example.com" });
    await Sentry.flush(1000);

    expect(sent).toHaveLength(1);
    const event = sent[0] as ErrorEvent & SentEvent;
    expect(event.exception?.values?.[0]?.value).toBe("bug in a route");
    expect(event.tags).toMatchObject({
      request_id: response.headers["x-request-id"],
    });
    const text = JSON.stringify(event);
    for (const secret of [
      "secret-session",
      "secret-bearer",
      "someone@example.com",
      "private",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("alerts are grouped: fixed message and fingerprint, an alert tag, ids only", async () => {
    reportAlert(ALERTS.deadLetter, { bookingId: "b1", sourceQueue: "q" });
    reportAlert(ALERTS.reminderMissed, { bookingId: "b2" });
    await Sentry.flush(1000);

    expect(sent).toEqual([
      expect.objectContaining({
        message: "Email job dead-lettered",
        level: "error",
        fingerprint: ["email-dead-letter"],
        tags: expect.objectContaining({ alert: "dead-letter" }),
        extra: { bookingId: "b1", sourceQueue: "q" },
      }),
      expect.objectContaining({
        message: "Reminder missed: event already started",
        level: "warning",
        fingerprint: ["reminder-missed"],
        tags: expect.objectContaining({ alert: "reminder-missed" }),
      }),
    ]);
  });

  it("SENTRY_VERIFY sends one start-up check event; without it, nothing", async () => {
    expect(sendStartupCheck({})).toBe(false);
    expect(sendStartupCheck({ SENTRY_VERIFY: "1" })).toBe(true);
    await Sentry.flush(1000);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      message: "Error monitoring check at start-up",
      level: "info",
      fingerprint: ["startup-check"],
    });
  });

  it("dead letter, both paths: the same grouped event, job and booking ids, no secret", async () => {
    // (a) permanent error on the first attempt
    await runEmailJob(emailJob(0), async () => {
      throw new EmailSendError(SECRET_IN_MESSAGE, false);
    });
    // (b) a retryable error on the last allowed attempt
    await runEmailJob(emailJob(5), async () => {
      throw new EmailSendError("Resend answered 503", true);
    });
    await Sentry.flush(1000);

    expect(sent).toHaveLength(2);
    for (const event of sent) {
      expect(event).toMatchObject({
        message: "Email job dead-lettered",
        level: "error",
        fingerprint: ["email-dead-letter"],
        tags: expect.objectContaining({ alert: "dead-letter" }),
        extra: expect.objectContaining({
          jobId: "job-1",
          bookingId: "booking-1",
          queue: QUEUES.bookingConfirmed,
        }),
      });
    }
    // Sent in parallel, so in either order: find each by its attempt count
    const extras = sent.map((event) => event.extra);
    expect(extras).toContainEqual(
      expect.objectContaining({
        attempts: 1,
        reason: "Resend rejected the address: postgresql://[redacted]",
      }),
    );
    expect(extras).toContainEqual(
      expect.objectContaining({ attempts: 6, reason: "Resend answered 503" }),
    );
    expect(JSON.stringify(sent)).not.toContain("s3cret");
  });
});

function emailJob(retryCount: number) {
  return {
    id: "job-1",
    name: QUEUES.bookingConfirmed,
    data: { bookingId: "booking-1" },
    retryCount,
    retryLimit: 5,
  };
}

// Child processes: a real process exits for real, so these show who ends
// the process and whether events are sent first.
function runNode(args: string[], env: NodeJS.ProcessEnv = {}) {
  return new Promise<{ code: number | null; lines: string[] }>((resolve) => {
    execFile(
      process.execPath,
      ["--import", "tsx", ...args],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          LOG_LEVEL: "info",
          ...env,
        },
        // A process that never exits (a broken build) is killed, so the
        // test fails instead of hanging Jest. Generous: each child compiles
        // TypeScript with tsx, ~3.5 s on an idle laptop but over 15 s while
        // Jest runs other files in parallel (seen once in 5 full runs)
        timeout: 45_000,
        killSignal: "SIGKILL",
      },
      (err, stdout) => {
        // Killed at the time limit: no exit code (never counted as 1)
        const failure = err as { code?: number | null; killed?: boolean };
        const code = !err ? 0 : failure.killed ? null : (failure.code ?? null);
        resolve({ code, lines: stdout.trim().split("\n") });
      },
    );
  });
}

describe("crashes vs graceful shutdown (child process)", () => {
  const fixture = "src/tests/fixtures/monitoring-process.ts";

  it("uncaught exception: Sentry sends it, then ends the process with 1; our shutdown doesn't run", async () => {
    const { code, lines } = await runNode([fixture, "uncaught"]);
    expect(lines).toContain("SENT crash: uncaught");
    expect(code).toBe(1);
    expect(lines.some((l) => l.includes("[shutdown]"))).toBe(false);
  }, 60_000);

  it("unhandled rejection: still ends the process (as Node does), after sending it", async () => {
    const { code, lines } = await runNode([fixture, "rejection"]);
    expect(lines).toContain("SENT crash: rejection");
    expect(code).toBe(1);
  }, 60_000);

  it("SIGTERM: our shutdown runs every step, waits for the queued event, then exits 0", async () => {
    const { code, lines } = await runNode([fixture, "sigterm"]);
    expect(code).toBe(0);
    const order = lines.filter(
      (l) => l.startsWith("[shutdown]") || l.startsWith("SENT"),
    );
    expect(order).toEqual([
      "[shutdown] SIGTERM: stopping",
      "[shutdown] requests: done",
      "[shutdown] jobs: done",
      "[shutdown] database: done",
      "SENT queued just before SIGTERM",
      "[shutdown] monitoring: done",
    ]);
  }, 60_000);
});

describe("start-up (child process)", () => {
  const fixture = "src/tests/fixtures/load-instrument-twice.ts";
  const startLines = (lines: string[]) =>
    lines.filter((l) => l.includes("[monitoring] error monitoring"));

  it("--import plus the fallback import starts monitoring once", async () => {
    const on = await runNode(["--import", "./src/instrument.ts", fixture], {
      SENTRY_DSN: "https://public@127.0.0.1:9/1",
      SENTRY_ENVIRONMENT: "ci-check",
    });
    expect(startLines(on.lines)).toHaveLength(1);
    expect(startLines(on.lines)[0]).toContain("error monitoring on");
    expect(startLines(on.lines)[0]).toContain('"environment":"ci-check"');
  }, 60_000);

  it("without a DSN it says it's off, and the API still starts", async () => {
    const off = await runNode(["--import", "./src/instrument.ts", fixture], {
      SENTRY_DSN: "",
    });
    expect(off.code).toBe(0);
    expect(startLines(off.lines)).toEqual([
      expect.stringContaining("error monitoring off (no SENTRY_DSN)"),
    ]);
  }, 60_000);
});
