import { createTransport, type NodeOptions } from "@sentry/node";

// A Sentry transport that never touches the network (tests only). Built on
// Sentry's own createTransport, so queueing and flush() behave as in
// production (flush waits for sends still in progress); only the HTTP
// request is replaced: each event is handed to `onEvent`.
export type SentEvent = Record<string, unknown> & { type?: string };

type TransportFactory = NonNullable<NodeOptions["transport"]>;

export function fakeTransport(
  onEvent: (event: SentEvent) => void,
  delayMs = 0,
): TransportFactory {
  return (options) =>
    createTransport(options, async (request) => {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      // An envelope is newline-separated JSON: envelope header, then an
      // item header and its payload for each item
      const body =
        typeof request.body === "string"
          ? request.body
          : new TextDecoder().decode(request.body);
      const lines = body.split("\n");
      for (let i = 1; i < lines.length - 1; i += 2) {
        const header = JSON.parse(lines[i] ?? "{}") as { type?: string };
        if (header.type === "event") {
          onEvent(JSON.parse(lines[i + 1] ?? "{}") as SentEvent);
        }
      }
      return { statusCode: 200 };
    });
}
