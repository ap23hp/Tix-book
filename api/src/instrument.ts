// Loaded before the rest of the API (decision 085):
//   node --import ./dist/instrument.js dist/index.js
// and also imported as the first line of index.ts, so a start command
// without --import still starts monitoring (later, but errors are still
// captured). Node loads a module once per URL, so with both it runs once.
// It reads its own .env: with --import it runs before prisma.ts loads it.
import "dotenv/config";
import * as Sentry from "@sentry/node";
import { rootLogger } from "./lib/logger.js";
import { monitoringOptions } from "./lib/monitoring.js";

const options = monitoringOptions();
if (options) {
  Sentry.init(options);
  rootLogger.info(
    { environment: options.environment, release: options.release ?? null },
    "[monitoring] error monitoring on",
  );
} else {
  rootLogger.info("[monitoring] error monitoring off (no SENTRY_DSN)");
}
