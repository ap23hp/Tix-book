// Run by logging.test.ts in a child process (not a test itself): logs many
// lines, then exits at once, the way the graceful shutdown ends. Every line
// must still reach stdout.
import { rootLogger } from "../../lib/logger.js";

const count = Number(process.argv[2] ?? 1000);
for (let i = 0; i < count; i++) {
  rootLogger.info({ i }, "line");
}
process.exit(0);
