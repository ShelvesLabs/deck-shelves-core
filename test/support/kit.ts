// The kit's fakes for a whole start: every port the user's state reads, with a settings file, an
// earlier line's pinned games, a profile on a charging trigger and counted listeners.
import { createHash, randomBytes } from "node:crypto";
import type { AppEvent, DeviceReadings, LibraryApp } from "../../src/ports";
import { parseSettings } from "../../src/settings/model";
import { startCore } from "../../src/start";
import { manualEnvironment, memoryStorage, scriptedBackend } from "./fakes";
import { fakeHost } from "./host";
import { fakeLibrary } from "./library";
import { settled } from "./settle";
import type { Doc } from "../../src/settings/values";

export const THURSDAY_3PM = Date.parse("2026-10-15T15:00:00Z");
const APPS: LibraryApp[] = [
  { appId: 10, name: "Alpha", kind: "game", installed: true },
  { appId: 20, name: "Bravo", kind: "game", installed: false },
  { appId: 30, name: "Charlie", kind: "game", installed: true },
];

export const FILE = parseSettings({
  enabled: true,
  smartShelvesEnabled: true,
  profileTriggersEnabled: true,
  shelves: [
    {
      id: "installed",
      title: "Installed",
      enabled: true,
      source: { type: "filter", filter: { condition: { filter: "installed" } } },
    },
  ],
  smartShelves: [
    {
      id: "office",
      title: "Office",
      enabled: true,
      mode: "quick_play",
      visibleHours: [{ start: 9, end: 17 }],
    },
  ],
  profiles: [
    {
      id: "prof_charging",
      name: "Charging",
      createdAt: "2026-01-01T00:00:00.000Z",
      snapshot: { enabled: true, hideRecents: true },
      trigger: { mode: "all", rules: [{ kind: "charging" }] },
    },
  ],
}).document;

// A port that counts who still listens, so the teardown can be checked.
function counted<T>() {
  const set = new Set<(value: T) => void>();
  return {
    size: () => set.size,
    subscribe(listener: (value: T) => void) {
      set.add(listener);
      return () => set.delete(listener);
    },
    tell(value: T) {
      for (const listener of [...set]) listener(value);
    },
  };
}

export function kit() {
  const env = Object.assign(manualEnvironment(THURSDAY_3PM), {
    digest: async (text: string) => createHash("sha256").update(text).digest("hex"),
    randomBytes: (count: number) => new Uint8Array(randomBytes(count)),
  });
  let readings: DeviceReadings = { charging: false };
  const device = counted<void>();
  const accountHeard = counted<void>();
  const events = counted<AppEvent>();
  let signedIn = "76561190000000001";
  const roaming = new Map<string, string>();
  const roamingReads: string[] = [];
  const written: Doc[] = [];
  const library = fakeLibrary([...APPS]);
  const libraryHeard = new Set<symbol>();
  const hear = library.subscribe.bind(library);
  library.subscribe = (listener) => {
    const token = Symbol();
    libraryHeard.add(token);
    const stop = hear(listener);
    return () => {
      libraryHeard.delete(token);
      stop();
    };
  };
  const backend = scriptedBackend({
    get_settings: () => ({ ok: true, state: written.at(-1) ?? FILE, rev: written.length + 1 }),
    set_settings: ({ settings }) => {
      written.push(settings as Doc);
      return true;
    },
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    create_backup: () => ({ ok: true, backups: [] }),
    earlier_import_marker: () => undefined,
    export_settings: ({ dest_path }) => dest_path !== "/full/disk.json",
    was_settings_recovered: () => false,
  });
  const bindings = {
    lifecycle: { activationId: "a1" },
    environment: {
      ...env,
      device: { read: () => readings, subscribe: (l: () => void) => device.subscribe(l) },
    },
    storage: memoryStorage(),
    library,
    backend,
    account: { current: () => signedIn, subscribe: (l: () => void) => accountHeard.subscribe(l) },
    appEvents: { subscribe: (l: (e: AppEvent) => void) => events.subscribe(l) },
    roamingStorage: {
      read: async (key: string) => {
        roamingReads.push(key);
        return roaming.get(key);
      },
      write: async (key: string, value: string) => {
        roaming.set(key, value);
      },
    },
    earlierRecords: {
      read: async (name: string) =>
        name === "ds-pinned-games-v1" ? JSON.stringify([30, 10]) : undefined,
    },
  };
  return {
    env,
    bindings,
    written,
    library,
    roamingReads,
    listening: () => device.size() + accountHeard.size() + events.size() + libraryHeard.size,
    async setReadings(next: DeviceReadings) {
      readings = next;
      device.tell();
      await env.advance(0);
    },
    switchAccount(id: string) {
      signedIn = id;
      accountHeard.tell();
    },
  };
}

export async function started() {
  const k = kit();
  const start = startCore(k.bindings, { host: fakeHost() });
  const features = start.features;
  if (!features || !start.activation) throw new Error("no features");
  await settled(k.env, features.started, 1_000);
  return { ...k, start, features, activation: start.activation };
}
