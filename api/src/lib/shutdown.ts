import type { Server } from "node:http";

// Graceful shutdown (decision 080). Render sends SIGTERM before it stops an
// instance (deploys, restarts) and SIGKILL 30 s later. In that window: stop
// taking requests, let the ones in progress finish, let pg-boss finish the
// job it's running, close the database pool, send the errors still queued
// for Sentry, then exit with 0.
//
// Steps run in this order on purpose: a request that is still running can
// confirm a booking, which saves an email job (needs pg-boss) in a Prisma
// transaction (needs the pool). So requests finish first, the queue second,
// the pool third. Monitoring is last, so an error in any step before it
// still reaches Sentry.

// Our own deadline, inside Render's 30 s: if something hangs (a request that
// never ends), exit with 1 ourselves rather than being killed mid-step
export const SHUTDOWN_DEADLINE_MS = 25_000;
// pg-boss's own wait for a running job; its default (30 s) is longer than
// the whole window
export const JOBS_STOP_TIMEOUT_MS = 15_000;
// Sending the errors still queued for Sentry (decision 086). 15 s jobs +
// 2 s monitoring stays inside the 25 s deadline.
export const MONITORING_CLOSE_TIMEOUT_MS = 2_000;

export type ShutdownSteps = {
  closeServer: () => Promise<void>;
  stopJobs: () => Promise<void>;
  disconnectDb: () => Promise<void>;
  // Last: errors from the steps above can still be sent (decision 086)
  closeMonitoring: () => Promise<void>;
};

export type ShutdownOptions = {
  exit: (code: number) => void;
  log: (line: string) => void;
  deadlineMs?: number;
  // Passed in so tests don't wait 25 real seconds
  startTimer?: (onTimeout: () => void, ms: number) => () => void;
};

function realTimer(onTimeout: () => void, ms: number) {
  const timer = setTimeout(onTimeout, ms);
  // The timer alone mustn't keep the process alive
  timer.unref();
  return () => clearTimeout(timer);
}

export function createShutdown(
  steps: ShutdownSteps,
  {
    exit,
    log,
    deadlineMs = SHUTDOWN_DEADLINE_MS,
    startTimer = realTimer,
  }: ShutdownOptions,
) {
  let started = false;

  return async function shutdown(signal: string): Promise<void> {
    // Render may send SIGTERM again, or someone presses Ctrl+C twice:
    // one shutdown at a time
    if (started) {
      log(`[shutdown] ${signal} again: already stopping`);
      return;
    }
    started = true;
    log(`[shutdown] ${signal}: stopping`);

    const cancelDeadline = startTimer(() => {
      log(`[shutdown] not finished after ${deadlineMs} ms: exiting anyway`);
      exit(1);
    }, deadlineMs);

    // Each step runs even if an earlier one failed: a broken queue is no
    // reason to leave database connections open
    let failed = false;
    for (const [name, step] of [
      ["requests", steps.closeServer],
      ["jobs", steps.stopJobs],
      ["database", steps.disconnectDb],
      ["monitoring", steps.closeMonitoring],
    ] as const) {
      try {
        await step();
        log(`[shutdown] ${name}: done`);
      } catch (err) {
        failed = true;
        // The message only: no request data, no connection string
        const message = err instanceof Error ? err.message : String(err);
        log(`[shutdown] ${name}: failed: ${message}`);
      }
    }

    cancelDeadline();
    exit(failed ? 1 : 0);
  };
}

// Stop accepting connections and resolve once every request in progress has
// had its answer. Since Node 19, close() also drops idle keep-alive
// connections, so an open browser tab doesn't hold the shutdown up.
export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}
