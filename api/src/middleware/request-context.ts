import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import type { Logger } from "pino";
import { rootLogger, runWithLogger } from "../lib/logger.js";

// Request IDs (decision 084). Every request gets its own id, generated
// here. An incoming x-request-id is never reused: a browser can send any
// value through Vercel's rewrite, so it's user input, and it would end up
// in every log line. The id goes back in the X-Request-Id header, so a
// user (or I, in the browser's network tab) can quote it.
export const REQUEST_ID_HEADER = "X-Request-Id";

// Render's own request id, if its proxy sends one. Logged as a separate
// field, only when it looks like an id, so our lines can be matched with
// Render's. Never used as our id.
const RNDR_ID = /^[A-Za-z0-9-]{1,64}$/;

// /health is called by the wake-up schedule (decision 052) and, in Docker,
// every 30 s by the health check: a line for each would only be noise.
// Only a failing /health is logged.
const QUIET_PATHS = new Set(["/health"]);

export function requestContext(base: Logger = rootLogger): RequestHandler {
  return (req, res, next) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    const rndrId = req.get("rndr-id");
    const logger = base.child({
      requestId,
      ...(rndrId && RNDR_ID.test(rndrId) && { rndrId }),
    });

    const started = performance.now();
    res.on("finish", () => {
      // The path only: a query string can hold search terms or tokens
      const path = req.originalUrl.split("?")[0];
      if (QUIET_PATHS.has(path ?? "") && res.statusCode < 500) return;
      logger.info(
        {
          method: req.method,
          path,
          status: res.statusCode,
          durationMs: Math.round(performance.now() - started),
        },
        "request completed",
      );
    });

    // Everything this request runs (routes, lib code, the error handler)
    // logs through this child logger, so every line has the requestId
    runWithLogger(logger, next);
  };
}
