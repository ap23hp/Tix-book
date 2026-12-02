// Run by monitoring.test.ts in a child process (not a test itself): a real
// Sentry client with our options and a fake transport, plus our graceful
// shutdown, to see who exits first and whether events still get sent.
// Every sent event and every shutdown line is written to stdout.
import { writeSync } from "node:fs";
import * as Sentry from "@sentry/node";
import { closeMonitoring, monitoringOptions } from "../../lib/monitoring.js";
import { createShutdown } from "../../lib/shutdown.js";
import { fakeTransport } from "./fake-transport.js";

const mode = process.argv[2];
const out = (line: string) => writeSync(1, line + "\n");

const options = monitoringOptions({
  SENTRY_DSN: "https://public@example.invalid/1",
  NODE_ENV: "production",
});
if (!options) throw new Error("options expected");
Sentry.init({
  ...options,
  // SENTRY_DEBUG=1: Sentry explains what it does (when a test fails)
  debug: process.env.SENTRY_DEBUG === "1",
  // Slow on purpose: shows whether the process waits for a send
  transport: fakeTransport((event) => {
    const value =
      (event.exception as { values?: { value?: string }[] } | undefined)
        ?.values?.[0]?.value ?? event.message;
    out(`SENT ${String(value)}`);
  }, 300),
});

const shutdown = createShutdown(
  {
    closeServer: async () => {},
    stopJobs: async () => {},
    disconnectDb: async () => {},
    closeMonitoring: () => closeMonitoring(2000),
  },
  { exit: (code) => process.exit(code), log: out },
);
process.on("SIGTERM", () => void shutdown("SIGTERM"));
// Keeps the process alive like the API's server does
setInterval(() => {}, 1000);

setTimeout(() => {
  if (mode === "uncaught") throw new Error("crash: uncaught");
  if (mode === "rejection") void Promise.reject(new Error("crash: rejection"));
  if (mode === "sigterm") {
    Sentry.captureMessage("queued just before SIGTERM");
    // What Render's SIGTERM does to the handlers. (A real signal can't be
    // sent to a handler on Windows; CI's api-docker job sends a real one.)
    process.emit("SIGTERM", "SIGTERM");
  }
}, 20);
