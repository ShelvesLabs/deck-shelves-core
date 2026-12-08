import type { DeckShelvesIntegration } from "@deck-shelves/api";
import type { Host } from "../../src/public-api/runtime";

interface Queued {
  integration: DeckShelvesIntegration;
  unsub?: () => void;
  canceled?: boolean;
}

// The shared queue lives under a symbol key a test builds for itself.
type Shared = { [queue: symbol]: Queued[] };

// A window-like global object: the runtime's global, the shared queue and the events.
export function fakeHost(): Host &
  Shared &
  Pick<EventTarget, "addEventListener" | "removeEventListener"> & { heard: string[] } {
  const target = new EventTarget();
  const heard: string[] = [];
  for (const type of ["deck-shelves:ready", "deck-shelves:teardown"])
    target.addEventListener(type, () => heard.push(type));
  return {
    heard,
    dispatchEvent: (event: Event) => target.dispatchEvent(event),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
}
