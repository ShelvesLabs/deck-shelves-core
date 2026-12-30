// The reference's source cases as the document stores them, and the reference world with the
// world's other plugin registered.
import { activate } from "../../src/activation";
import type { DeviceReadings } from "../../src/ports";
import type { DocumentSource } from "../../src/public-api/reads";
import { migrate } from "../../src/settings/model";
import type { Stored } from "../../src/settings/values";
import { manualEnvironment } from "./fakes";
import { fakeHost } from "./host";
import { worldLibrary, worldSources } from "./library";
import { fixture } from "./reference";
import { library, type World } from "./snapshot";

export interface SourceCase {
  id: string;
  source: Stored;
  limit?: number;
  sort?: string | string[];
  reverse?: boolean | boolean[];
  options?: { hiddenAppIds?: number[]; dedupeByName?: boolean };
  shelfId?: string;
  battery?: { level: number; state: string };
  shelf?: Stored;
}

export const CLOCK = Date.parse("2026-10-15T15:00:00Z");

export const sourceCases = () => fixture<{ cases: SourceCase[] }>("inputs/sources.json").cases;

const common = (c: SourceCase) => ({
  id: c.shelfId ?? "case",
  title: "Case",
  limit: c.limit,
  sort: c.sort,
  sortReverse: c.reverse,
});

function shelfEntry(c: SourceCase): Stored {
  const shelf = {
    ...common(c),
    hiddenAppIds: c.options?.hiddenAppIds,
    dedupeByExactName: c.options?.dedupeByName,
    source: c.source,
    ...c.shelf,
  };
  return ((migrate({ schemaVersion: 2, shelves: [shelf] }) as Stored).shelves as Stored[])[0];
}

// A smart source is a smart shelf, as the release resolves one.
function smartEntry(c: SourceCase): Stored {
  const { type: _type, ...source } = c.source;
  const doc = { schemaVersion: 2, smartShelves: [{ ...common(c), ...source }] };
  return ((migrate(doc) as Stored).smartShelves as Stored[])[0];
}

export interface StoredCase {
  readonly list: "shelves" | "smartShelves";
  readonly entry: Stored;
}

/** The case's entry and the list that stores it. */
export const storedCase = (c: SourceCase): StoredCase =>
  c.source.type === "smart"
    ? { list: "smartShelves", entry: smartEntry(c) }
    : { list: "shelves", entry: shelfEntry(c) };

/** The device's readings a case names. */
export const readingsOf = (c: SourceCase): DeviceReadings =>
  c.battery
    ? { batteryLevel: c.battery.level * 100, charging: c.battery.state !== "discharging" }
    : {};

/** The core over the reference world, with the world's other plugin as it registers. */
export function startWorld(readings: DeviceReadings = {}, document?: DocumentSource) {
  const env = Object.assign(manualEnvironment(CLOCK), {
    device: { read: () => readings, subscribe: () => () => {} },
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    seed: () => 1,
    ...(document ? { document } : {}),
    ...worldSources(),
  });
  const ext = library().external as World["external"] & { smart: Record<string, number[]> };
  const plugin = core.runtime.global.api;
  for (const [id, apps] of Object.entries(ext.sources))
    plugin.registerShelfSource({ id, resolve: (limit) => apps.slice(0, limit) });
  for (const [id, apps] of Object.entries(ext.smart))
    plugin.registerSmartShelfSource({ id, resolve: (limit) => apps.slice(0, limit) });
  return { env, core };
}
