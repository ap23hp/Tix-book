import * as Sentry from "@sentry/node";
import type { ErrorEvent, NodeOptions } from "@sentry/node";
import { redactSecrets } from "./logger.js";

// Error monitoring with Sentry (decisions 086–088). The only file that
// talks to Sentry: the rest of the API calls these functions, which do
// nothing when Sentry isn't running (no SENTRY_DSN, tests, CI).

type Env = Record<string, string | undefined>;

// The Sentry options, or null when Sentry must not start: no DSN, or a test
// run (a DSN in someone's local .env must never make the tests send).
// Errors only: no tracesSampleRate (no tracing), no profiling, no logs
// (v11 sends logs only through Sentry.logger or a logging integration,
// neither used), no sessions, no breadcrumbs.
export function monitoringOptions(env: Env = process.env): NodeOptions | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || env.NODE_ENV === "test") return null;
  return {
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || "development",
    // Render sets RENDER_GIT_COMMIT (the deployed commit) at runtime
    release: env.SENTRY_RELEASE || env.RENDER_GIT_COMMIT || undefined,
    // v11 removed sendDefaultPii: unset, everything below is collected.
    // All off, so nothing personal is attached by the SDK in the first
    // place; scrubEvent is the second layer.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    // Replace the default integrations of the same name:
    // - http: no breadcrumbs (outgoing URLs), no sessions (release health
    //   data on every request), no spans, and no sentry-trace / baggage
    //   headers added to our calls to Resend, Stripe or Upstash
    // - express: no automatic capture; our error handler captures the
    //   500s itself, so 4xx answers never use up the quota
    integrations: [
      Sentry.httpIntegration({
        breadcrumbs: false,
        sessions: false,
        spans: false,
        tracePropagation: false,
      }),
      Sentry.expressIntegration({ shouldHandleError: false }),
      // An unhandled promise rejection still ends the process, as Node does
      // without Sentry ("warn", Sentry's default, would keep it running)
      Sentry.onUnhandledRejectionIntegration({ mode: "strict" }),
    ],
    sendClientReports: false,
    beforeBreadcrumb: () => null,
    beforeSend: (event) => scrubEvent(event),
  };
}

const SENSITIVE_KEY = /cookie|authorization/i;

// The last step before an event leaves the server, for every error and
// message (decision 087). The SDK shouldn't have collected any of this
// (dataCollection), but matching by name is "best effort", so we remove it
// again here: request headers, cookies, body and query string, user, the
// machine's name and breadcrumbs, and secrets inside error messages.
export function scrubEvent<E extends ErrorEvent>(event: E): E {
  if (event.request) {
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    delete event.request.env;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
  }
  delete event.user;
  delete event.breadcrumbs;
  delete event.server_name;
  for (const bag of [event.extra, ...Object.values(event.contexts ?? {})]) {
    if (!bag || typeof bag !== "object") continue;
    const record = bag as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (SENSITIVE_KEY.test(key)) delete record[key];
    }
  }
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = redactSecrets(exception.value);
  }
  if (event.message) event.message = redactSecrets(event.message);
  if (event.logentry?.message) {
    event.logentry.message = redactSecrets(event.logentry.message);
  }
  return event;
}

export function isMonitoringOn(): boolean {
  return Sentry.isInitialized();
}

// A 500 from the error handler: the request id as a tag, so the event and
// the log line can be found from each other (decision 084)
export function captureServerError(err: unknown, requestId?: string): void {
  if (!isMonitoringOn()) return;
  Sentry.captureException(err, {
    tags: requestId ? { request_id: requestId } : {},
  });
}

// Events that aren't exceptions but need an alert (decision 088). A fixed
// message and fingerprint, so every occurrence lands in one Sentry issue,
// and an `alert` tag that the alert rules filter on.
export type Alert = {
  message: string;
  fingerprint: string;
  tag: string;
  level: "error" | "warning" | "info";
};

export const ALERTS = {
  deadLetter: {
    message: "Email job dead-lettered",
    fingerprint: "email-dead-letter",
    tag: "dead-letter",
    level: "error",
  },
  reminderMissed: {
    message: "Reminder missed: event already started",
    fingerprint: "reminder-missed",
    tag: "reminder-missed",
    level: "warning",
  },
  startupCheck: {
    message: "Error monitoring check at start-up",
    fingerprint: "startup-check",
    tag: "startup-check",
    level: "info",
  },
} satisfies Record<string, Alert>;

// Ids only in `details` (job, booking, queue): never an address or a name
export function reportAlert(
  alert: Alert,
  details: Record<string, string | number> = {},
): void {
  if (!isMonitoringOn()) return;
  Sentry.captureMessage(alert.message, {
    level: alert.level,
    fingerprint: [alert.fingerprint],
    tags: { alert: alert.tag },
    extra: details,
  });
}

// SENTRY_VERIFY set on Render: one event at start-up, to check the DSN,
// environment and release in production without a public route
// (decision 090). Removed again right after the check.
export function sendStartupCheck(env: Env = process.env): boolean {
  if (!env.SENTRY_VERIFY || !isMonitoringOn()) return false;
  reportAlert(ALERTS.startupCheck);
  return true;
}

// true once everything queued has been handed to the transport (or there
// was nothing to send). It does NOT prove Sentry accepted the events.
export async function flushMonitoring(timeoutMs = 5000): Promise<boolean> {
  if (!isMonitoringOn()) return true;
  return Sentry.flush(timeoutMs);
}

// Last shutdown step: send what's queued, then switch Sentry off
export async function closeMonitoring(timeoutMs = 2000): Promise<void> {
  if (!isMonitoringOn()) return;
  if (!(await Sentry.close(timeoutMs))) {
    throw new Error(`events not sent within ${timeoutMs} ms`);
  }
}
