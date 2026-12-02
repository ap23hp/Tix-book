// Run by monitoring.test.ts in a child process (not a test itself), started
// with --import ./src/instrument.ts, like the real start command. This
// import is index.ts's fallback: monitoring must still start only once.
import "../../instrument.js";
