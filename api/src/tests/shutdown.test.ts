import { describe, it, expect } from "@jest/globals";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { closeServer, createShutdown } from "../lib/shutdown.js";

// Graceful shutdown (decision 080). No database: the steps are fakes that
// record what happened, so the order and the deadline can be checked exactly.

function setup(
  overrides: Partial<
    Record<"requests" | "jobs" | "database" | "monitoring", () => Promise<void>>
  > = {},
) {
  const calls: string[] = [];
  const lines: string[] = [];
  const exits: number[] = [];
  let fireDeadline = () => {};
  let deadlineCancelled = false;

  const step =
    (name: "requests" | "jobs" | "database" | "monitoring") => async () => {
      calls.push(name);
      await overrides[name]?.();
    };

  const shutdown = createShutdown(
    {
      closeServer: step("requests"),
      stopJobs: step("jobs"),
      disconnectDb: step("database"),
      closeMonitoring: step("monitoring"),
    },
    {
      exit: (code) => exits.push(code),
      log: (line) => lines.push(line),
      deadlineMs: 25_000,
      // Keeps the deadline's callback instead of waiting 25 real seconds
      startTimer: (onTimeout) => {
        fireDeadline = onTimeout;
        return () => {
          deadlineCancelled = true;
        };
      },
    },
  );

  return {
    shutdown,
    calls,
    lines,
    exits,
    fireDeadline: () => fireDeadline(),
    deadlineCancelled: () => deadlineCancelled,
  };
}

describe("createShutdown", () => {
  it("finishes requests, then jobs, closes the database, sends monitoring last, exits with 0", async () => {
    const t = setup();
    await t.shutdown("SIGTERM");

    expect(t.calls).toEqual(["requests", "jobs", "database", "monitoring"]);
    expect(t.exits).toEqual([0]);
    expect(t.deadlineCancelled()).toBe(true);
    expect(t.lines[0]).toBe("[shutdown] SIGTERM: stopping");
  });

  it("ignores a second signal while it's already stopping", async () => {
    const t = setup();
    await Promise.all([t.shutdown("SIGTERM"), t.shutdown("SIGINT")]);

    expect(t.calls).toEqual(["requests", "jobs", "database", "monitoring"]);
    expect(t.exits).toEqual([0]);
    expect(t.lines).toContain("[shutdown] SIGINT again: already stopping");
  });

  it("still closes the database and monitoring when stopping the jobs fails, then exits with 1", async () => {
    const t = setup({
      jobs: async () => {
        throw new Error("queue unreachable");
      },
    });
    await t.shutdown("SIGTERM");

    expect(t.calls).toEqual(["requests", "jobs", "database", "monitoring"]);
    expect(t.lines).toContain("[shutdown] jobs: failed: queue unreachable");
    expect(t.exits).toEqual([1]);
  });

  it("a failed monitoring step is logged and exits with 1, after everything else", async () => {
    const t = setup({
      monitoring: async () => {
        throw new Error("events not sent within 2000 ms");
      },
    });
    await t.shutdown("SIGTERM");

    expect(t.calls).toEqual(["requests", "jobs", "database", "monitoring"]);
    expect(t.lines).toContain(
      "[shutdown] monitoring: failed: events not sent within 2000 ms",
    );
    expect(t.exits).toEqual([1]);
  });

  it("exits with 1 at the deadline when a step never finishes", async () => {
    // A request that never ends
    const t = setup({ requests: () => new Promise<void>(() => {}) });
    void t.shutdown("SIGTERM");
    await Promise.resolve();

    expect(t.exits).toEqual([]); // still waiting
    t.fireDeadline();

    expect(t.exits).toEqual([1]);
    expect(t.lines).toContain(
      "[shutdown] not finished after 25000 ms: exiting anyway",
    );
    // It never got past the stuck step
    expect(t.calls).toEqual(["requests"]);
  });
});

describe("closeServer", () => {
  it("lets a request in progress finish, then refuses new connections", async () => {
    let requestArrived = () => {};
    const arrived = new Promise<void>((resolve) => {
      requestArrived = resolve;
    });
    const order: string[] = [];
    // A slow route: answers 200 ms after the request arrives
    const server = createServer((_req, res) => {
      requestArrived();
      setTimeout(() => {
        res.end("finished");
        order.push("answered");
      }, 200);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    const inProgress = fetch(url);
    await arrived;
    // SIGTERM arrives mid-request
    const closed = closeServer(server).then(() => order.push("closed"));

    const response = await inProgress;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("finished");
    await closed;
    // closeServer waited for the answer (the next step would otherwise
    // stop the queue or close the pool under a running request)
    expect(order).toEqual(["answered", "closed"]);

    await expect(fetch(url)).rejects.toThrow();
  });
});
