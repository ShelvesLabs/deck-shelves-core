import type { Host } from "../../src/public-api/runtime";

// A window-like global object: the runtime's global, the shared queue and the events.
export function fakeHost(): Host & Record<PropertyKey, any> & { heard: string[] } {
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
