// First: starts error monitoring before anything else runs (decision 085)
import "./instrument.js";
import app from "./app.js";
import { startJobs, stopJobs } from "./lib/jobs.js";
import { rootLogger } from "./lib/logger.js";
import { closeMonitoring, sendStartupCheck } from "./lib/monitoring.js";
import { prisma } from "./lib/prisma.js";
import { storeKind } from "./lib/redis.js";
import {
  closeServer,
  createShutdown,
  JOBS_STOP_TIMEOUT_MS,
  MONITORING_CLOSE_TIMEOUT_MS,
} from "./lib/shutdown.js";

const PORT = Number(process.env.PORT) || 4000;

// pg-boss starts BEFORE the API takes requests: a booking that is confirmed
// saves its email job in the same transaction, which needs the queue ready.
// If it can't start (e.g. the database is unreachable), the process exits
// and Render keeps the previous deploy running instead of a broken one.
await startJobs({ workers: true });

const server = app.listen(PORT, () => {
  rootLogger.info({ port: PORT }, "API running");
  // Which store the cache and rate limits use (never the URL or token)
  rootLogger.info(`[redis] cache and rate limits use: ${storeKind}`);
  // SENTRY_VERIFY set on Render: one check event (decision 090)
  if (sendStartupCheck()) {
    rootLogger.info("[monitoring] start-up check event sent");
  }
});

// Render sends SIGTERM before stopping the service (deploys, restarts);
// Docker's `docker stop` does too; Ctrl+C locally sends SIGINT.
// See lib/shutdown.ts for the order and the deadline (decision 080).
const shutdown = createShutdown(
  {
    closeServer: () => closeServer(server),
    stopJobs: () => stopJobs(JOBS_STOP_TIMEOUT_MS),
    disconnectDb: () => prisma.$disconnect(),
    closeMonitoring: () => closeMonitoring(MONITORING_CLOSE_TIMEOUT_MS),
  },
  // process.exit is safe for the logs: pino writes what it still has
  // buffered synchronously on exit
  {
    exit: (code) => process.exit(code),
    log: (line) => rootLogger.info(line),
  },
);
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
