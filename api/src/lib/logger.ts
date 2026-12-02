import { AsyncLocalStorage } from "node:async_hooks";
import { pino, stdSerializers, stdTimeFunctions } from "pino";
import type { DestinationStream, Logger } from "pino";

// Structured logs (decision 083): one JSON object per line on stdout, so a
// line can be searched by its fields ("requestId":"…") instead of guessing
// at free text. Render keeps whatever the process writes to stdout.

// Paths pino replaces with "[Redacted]" before a line is written. A safety
// net only: the code never logs these on purpose. Email addresses are
// personal data and are never logged; ids are logged instead.
export const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
  "headers.cookie",
  "headers.authorization",
  'headers["set-cookie"]',
  "password",
  "*.password",
  "token",
  "*.token",
  "email",
  "*.email",
];

// Error messages can carry infrastructure details we don't want in logs
// (or, later, in Sentry): a driver that prints its connection string, or
// Prisma's "Can't reach database server at `ep-….neon.tech:5432`".
// Best effort, by pattern: it can't recognise a secret with no structure.
const URL_WITH_CREDENTIALS =
  /\b([a-z][a-z0-9+.-]*):\/\/[^\s/@'"`]+@[^\s'"`]+/gi;
const INFRA_HOST = /\b(?:[a-z0-9-]+\.)+(?:neon\.tech|upstash\.io)(?::\d+)?\b/gi;

export function redactSecrets(text: string): string {
  return text
    .replace(URL_WITH_CREDENTIALS, "$1://[redacted]")
    .replace(INFRA_HOST, "[host]");
}

// pino's standard error serializer (type, message, stack, other own
// fields), then the message and stack cleaned. The cause's message and
// stack are already folded into these two by the standard serializer.
function errSerializer(err: Error) {
  const out = stdSerializers.err(err);
  if (typeof out.message === "string") out.message = redactSecrets(out.message);
  if (typeof out.stack === "string") out.stack = redactSecrets(out.stack);
  return out;
}

function defaultLevel(): string {
  if (process.env.LOG_LEVEL) return process.env.LOG_LEVEL;
  // Tests stay quiet; a test that checks log output passes its own stream
  return process.env.NODE_ENV === "test" ? "silent" : "info";
}

export function createLogger(
  destination?: DestinationStream,
  level: string = defaultLevel(),
): Logger {
  const options = {
    level,
    // No pid and hostname on every line: Render already shows which
    // instance wrote it
    base: undefined,
    timestamp: stdTimeFunctions.isoTime,
    // "level":"info" instead of "level":30, readable when searching
    formatters: { level: (label: string) => ({ level: label }) },
    redact: REDACT_PATHS,
    serializers: { err: errSerializer },
  };
  // Without a destination pino writes to stdout, buffered, and writes what
  // is left synchronously when the process exits (so process.exit after a
  // graceful shutdown doesn't lose the last lines)
  return destination ? pino(options, destination) : pino(options);
}

export const rootLogger = createLogger();

// The logger for the work in progress: a request or a background job puts
// a child logger (with its requestId or jobId) here, and every line logged
// while that work runs carries it, without passing ids through every call.
const current = new AsyncLocalStorage<Logger>();

export function getLogger(): Logger {
  return current.getStore() ?? rootLogger;
}

export function runWithLogger<T>(logger: Logger, fn: () => T): T {
  return current.run(logger, fn);
}
