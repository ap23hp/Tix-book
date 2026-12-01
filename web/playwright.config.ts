import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser against the real app (web + API + dev
// database). Jest covers components on their own; these check the pages
// work together, including the async Server Components Jest can't render
// (decision 021).
export default defineConfig({
  testDir: "./e2e",
  // Fail fast on a forgotten test.only
  forbidOnly: true,
  // The first page load in dev mode compiles the page, which can be slow
  timeout: 60_000,
  // Same reason: on a cold dev server, the first visit to a page can take
  // longer than the default 5 seconds while it compiles (seen with the
  // event page when tests ran in parallel)
  expect: { timeout: 15_000 },
  // CI only: retry a failed test once, so one slow moment doesn't block a
  // merge. An exception to decision 074, with a rule: the report lists every
  // retried test as "flaky", and a flaky test is a bug to fix, not to retry
  // forever (decision 076). Locally: no retries, so flakiness stays visible.
  retries: process.env.CI ? 1 : 0,
  // "github" adds a warning on the PR for each flaky or failed test; the
  // HTML report (with traces) is uploaded when the job fails
  reporter: process.env.CI
    ? [["list"], ["github"], ["html", { open: "never" }]]
    : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  // Start the API and the web app for the tests, or reuse ones that are
  // already running (e.g. your own `npm run dev`).
  webServer: [
    {
      // Plain tsx, not `npm run dev` (tsx watch): when started by another
      // program (Playwright, the editor's launcher), `tsx watch` printed its
      // banner and never started the server. Tests don't need restart-on-save.
      command: "npx tsx src/index.ts",
      cwd: "../api",
      url: "http://localhost:4000/health",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      // CI: the production build (made in an earlier step), because the dev
      // server compiles each page on its first visit, which once took over
      // 15 s and is the likely cause of scan.spec.ts's flaky failures.
      // Locally: the dev server, as before.
      command: process.env.CI ? "npm run start" : "npm run dev",
      url: "http://localhost:3000",
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
