// The visibility and trigger rules of a whole activation, over device readings the test sets.
import { activate } from "../../src/activation";
import type { AppEvent, DeviceReadings, LibraryApp } from "../../src/ports";
import type { TriggerRules } from "../../src/profiles/triggers";
import type { SettingsDocument } from "../../src/settings/model";
import { manualEnvironment } from "./fakes";
import { fakeHost } from "./host";
import { fakeLibrary } from "./library";
import { settled } from "./settle";

export async function liveRules(
  readings: DeviceReadings = {},
  options: {
    readonly now?: number;
    readonly offsetMinutes?: number;
    readonly document?: SettingsDocument;
    readonly apps?: readonly LibraryApp[];
  } = {},
) {
  let shown = readings;
  const heard = new Set<() => void>();
  const events = new Set<(event: AppEvent) => void>();
  const env = Object.assign(manualEnvironment(options.now ?? 0), {
    device: {
      read: () => shown,
      subscribe(listener: () => void) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
  });
  if (options.offsetMinutes !== undefined)
    Object.assign(env.clock, { offsetMinutes: () => options.offsetMinutes });
  const doc = options.document;
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: fakeLibrary([...(options.apps ?? [])]),
    appEvents: {
      subscribe(listener) {
        events.add(listener);
        return () => events.delete(listener);
      },
    },
    ...(doc ? { document: { current: () => doc, subscribe: () => () => {} } } : {}),
    journal: { records: [], next: 1 },
  });
  await settled(env, core.rules.ready);
  const triggers: TriggerRules = {
    matches: (t, now) => core.rules.triggers(t, now),
    nextFlip: (t, now) => core.rules.nextChange(t, now),
    subscribe: (listener) => core.rules.subscribe(listener),
  };
  return {
    env,
    core,
    rules: core.rules,
    triggers,
    /** New readings, then the next read of the device's cells. */
    async set(next: DeviceReadings) {
      shown = next;
      for (const listener of [...heard]) listener();
      await env.advance(0);
    },
    async start(appId: number) {
      for (const listener of [...events]) listener({ kind: "start", at: env.clock.now(), appId });
      await env.advance(0);
    },
  };
}
