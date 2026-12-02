import { describe, it, expect, afterEach } from "@jest/globals";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import express from "express";
import request from "supertest";
import app, { errorHandler } from "../app.js";
import { HttpError } from "../lib/errors.js";
import {
  createLogger,
  getLogger,
  redactSecrets,
  rootLogger,
  runWithLogger,
} from "../lib/logger.js";
import { requestContext } from "../middleware/request-context.js";

// No database, no network: a logger that writes into an array, and small
// Express apps built from the real middleware and error handler.
function capture(level = "info") {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger(
    { write: (line: string) => void lines.push(JSON.parse(line)) },
    level,
  );
  return { logger, lines };
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("logger", () => {
  afterEach(() => {
    delete process.env.LOG_LEVEL;
  });

  it("writes one JSON line: level as a label, ISO time, no pid or hostname", () => {
    const { logger, lines } = capture();
    logger.info({ bookingId: "b1" }, "hello");

    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({
      level: "info",
      time: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      ),
      bookingId: "b1",
      msg: "hello",
    });
  });

  it("redacts cookies, auth headers, passwords, tokens and email addresses", () => {
    const { logger, lines } = capture();
    logger.info(
      {
        req: { headers: { cookie: "session=abc", authorization: "Bearer x" } },
        res: { headers: { "set-cookie": "session=abc" } },
        user: { email: "someone@example.com", password: "hunter2" },
        token: "t0k3n",
        email: "other@example.com",
      },
      "request",
    );

    const text = JSON.stringify(lines[0]);
    for (const secret of [
      "session=abc",
      "Bearer x",
      "someone@example.com",
      "hunter2",
      "t0k3n",
      "other@example.com",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain("[Redacted]");
  });

  it("logged errors lose connection strings and database host names", () => {
    const { logger, lines } = capture();
    const cause = new Error(
      "Can't reach database server at `ep-cool-name-123.eu-central-1.aws.neon.tech:5432`",
    );
    const err = new Error(
      "connect failed: postgresql://app:s3cret@db.internal:5432/tixbook",
      { cause },
    );
    logger.error({ err }, "unhandled error");

    const logged = lines[0]?.err as { message: string; stack: string };
    for (const field of [logged.message, logged.stack]) {
      expect(field).not.toContain("s3cret");
      expect(field).not.toContain("db.internal");
      expect(field).not.toContain("neon.tech");
    }
    // Still useful: what kind of failure, and the cause's message
    expect(logged.message).toContain("postgresql://[redacted]");
    expect(logged.message).toContain("Can't reach database server at `[host]`");
  });

  it("redactSecrets leaves ordinary text alone", () => {
    const text =
      "Seat hold expired for booking 42 (see https://tix-book.vercel.app/x)";
    expect(redactSecrets(text)).toBe(text);
    expect(
      redactSecrets("redis at fine-cat-123.upstash.io:6379 timed out"),
    ).toBe("redis at [host] timed out");
  });

  it("is silent in tests unless LOG_LEVEL says otherwise", () => {
    const quiet: string[] = [];
    createLogger({ write: (l: string) => void quiet.push(l) }).error("nope");
    expect(quiet).toHaveLength(0);

    process.env.LOG_LEVEL = "warn";
    const loud: string[] = [];
    const logger = createLogger({ write: (l: string) => void loud.push(l) });
    logger.info("below warn");
    logger.warn("shown");
    expect(loud).toHaveLength(1);
  });

  it("getLogger returns the logger of the work in progress, across awaits", async () => {
    expect(getLogger()).toBe(rootLogger);
    const { logger, lines } = capture();
    const child = logger.child({ jobId: "job-1" });

    await runWithLogger(child, async () => {
      await new Promise((resolve) => setImmediate(resolve));
      getLogger().info("inside");
    });
    expect(getLogger()).toBe(rootLogger);
    expect(lines[0]).toMatchObject({ jobId: "job-1", msg: "inside" });
  });

  it("keeps every line when the process exits straight after logging", async () => {
    // Real stdout in a real process: pino buffers it, and must write what
    // is left when process.exit runs (as at the end of a graceful shutdown)
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "src/tests/fixtures/log-then-exit.ts", "5000"],
      { env: { ...process.env, NODE_ENV: "production", LOG_LEVEL: "info" } },
    );
    const lines = stdout.trim().split("\n");
    expect(lines).toHaveLength(5000);
    expect(JSON.parse(lines[4999] ?? "")).toMatchObject({ i: 4999 });
  }, 20_000);
});

describe("request ids", () => {
  it("every response gets its own X-Request-Id (a UUID)", async () => {
    const first = await request(app).get("/health");
    const second = await request(app).get("/api/v1/nope");

    expect(first.headers["x-request-id"]).toMatch(UUID);
    expect(second.headers["x-request-id"]).toMatch(UUID);
    expect(first.headers["x-request-id"]).not.toBe(
      second.headers["x-request-id"],
    );
  });

  it("never reuses an incoming x-request-id (it's user input)", async () => {
    const response = await request(app)
      .get("/health")
      .set("X-Request-Id", "chosen-by-the-client");

    expect(response.headers["x-request-id"]).not.toBe("chosen-by-the-client");
    expect(response.headers["x-request-id"]).toMatch(UUID);
  });

  // A small app with the real middleware, logging into an array
  function appWith(logger = capture()) {
    const small = express();
    small.use(requestContext(logger.logger));
    small.get("/health", (_req, res) => {
      res.json({ status: "ok" });
    });
    small.get("/work", async (_req, res) => {
      await new Promise((resolve) => setImmediate(resolve));
      // Lib code doesn't get the request: it asks for the current logger
      getLogger().info("doing the work");
      res.json({ done: true });
    });
    small.get("/bad", () => {
      throw new HttpError(400, "Bad input");
    });
    small.get("/bug", async () => {
      await new Promise((resolve) => setImmediate(resolve));
      throw new Error(
        "bug at postgresql://u:pw@ep-x-1.eu-central-1.aws.neon.tech/db",
      );
    });
    small.use(errorHandler);
    return { app: small, lines: logger.lines };
  }

  it("every line logged during a request carries its requestId", async () => {
    const { app: small, lines } = appWith();
    const response = await request(small).get("/work");
    const id = response.headers["x-request-id"];

    expect(lines.map((l) => l.msg)).toEqual([
      "doing the work",
      "request completed",
    ]);
    for (const line of lines) expect(line.requestId).toBe(id);
  });

  it("one line per request: method, path without query string, status, duration", async () => {
    const { app: small, lines } = appWith();
    await request(small)
      .get("/work?q=private+search&token=abc")
      .set("Cookie", "session=secret-session");

    expect(lines.at(-1)).toEqual({
      level: "info",
      time: expect.any(String),
      requestId: expect.stringMatching(UUID),
      method: "GET",
      path: "/work",
      status: 200,
      durationMs: expect.any(Number),
      msg: "request completed",
    });
    const text = JSON.stringify(lines);
    expect(text).not.toContain("private");
    expect(text).not.toContain("abc");
    expect(text).not.toContain("secret-session");
  });

  it("logs Render's rndr-id separately, only when it looks like an id", async () => {
    const { app: small, lines } = appWith();
    await request(small).get("/work").set("rndr-id", "abc-123");
    await request(small).get("/work").set("rndr-id", "x".repeat(65));
    await request(small).get("/work").set("rndr-id", "a b");

    const completed = lines.filter((l) => l.msg === "request completed");
    expect(completed[0]?.rndrId).toBe("abc-123");
    expect(completed[0]?.requestId).not.toBe("abc-123");
    expect(completed[1]).not.toHaveProperty("rndrId");
    expect(completed[2]).not.toHaveProperty("rndrId");
  });

  it("a successful /health isn't logged (wake-ups and health checks)", async () => {
    const { app: small, lines } = appWith();
    await request(small).get("/health");
    expect(lines).toHaveLength(0);
  });

  it("a 500 answer includes the requestId, and the error is logged with it", async () => {
    const { app: small, lines } = appWith();
    const response = await request(small).get("/bug");
    const id = response.headers["x-request-id"];

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: "Something went wrong",
      requestId: id,
    });

    const logged = lines.find((l) => l.msg === "unhandled error");
    expect(logged?.level).toBe("error");
    expect(logged?.requestId).toBe(id);
    expect(JSON.stringify(logged)).not.toContain("pw@");
    expect(JSON.stringify(logged)).not.toContain("neon.tech");
  });

  it("a 4xx answer stays { error } (no requestId in the body, header only)", async () => {
    const { app: small } = appWith();
    const response = await request(small).get("/bad");

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Bad input" });
    expect(response.headers["x-request-id"]).toMatch(UUID);
  });
});
