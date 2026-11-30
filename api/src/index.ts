import app from "./app.js";
import { startJobs, stopJobs } from "./lib/jobs.js";
import { prisma } from "./lib/prisma.js";
import { storeKind } from "./lib/redis.js";
import { proxyArmedLine } from "./lib/proxy-log.js";
import {
  closeServer,
  createShutdown,
  JOBS_STOP_TIMEOUT_MS,
} from "./lib/shutdown.js";

const PORT = Number(process.env.PORT) || 4000;

// pg-boss starts BEFORE the API takes requests: a booking that is confirmed
// saves its email job in the same transaction, which needs the queue ready.
// If it can't start (e.g. the database is unreachable), the process exits
// and Render keeps the previous deploy running instead of a broken one.
await startJobs({ workers: true });

const server = app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
  // So "no [proxy] lines" can't be mistaken for "this code isn't running"
  console.log(proxyArmedLine());
  // Which store the cache and rate limits use (never the URL or token)
  console.log(`[redis] cache and rate limits use: ${storeKind}`);
});

// Render sends SIGTERM before stopping the service (deploys, restarts);
// Docker's `docker stop` does too; Ctrl+C locally sends SIGINT.
// See lib/shutdown.ts for the order and the deadline (decision 080).
const shutdown = createShutdown(
  {
    closeServer: () => closeServer(server),
    stopJobs: () => stopJobs(JOBS_STOP_TIMEOUT_MS),
    disconnectDb: () => prisma.$disconnect(),
  },
  { exit: (code) => process.exit(code), log: (line) => console.log(line) },
);
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
