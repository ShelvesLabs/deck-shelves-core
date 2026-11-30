// One broker snapshot for a set of apps, as the Engine reads it: every game field of each app, and
// each device field repeated on every app, so a condition on the device reads like any other.
import type { AppId, Cell, FieldType, Snapshot } from "@shelveslabs/resolver";
import type { Broker, CellRead } from "../broker/broker";

export interface Gathered {
  readonly snapshot: Snapshot;
  /** The device's own cells, by field id. */
  readonly device: ReadonlyMap<string, CellRead>;
}

export type Gather = (apps: readonly AppId[], signal?: AbortSignal) => Promise<Gathered>;

export function gatherer(broker: Broker, library: () => readonly AppId[]): Gather {
  return async (apps, signal) => {
    const catalog = broker.fields();
    const byScope = { game: [] as string[], device: [] as string[] };
    const types: Record<string, FieldType> = {};
    for (const [id, field] of catalog) {
      byScope[field.descriptor.scope].push(id);
      types[id] = field.type;
    }
    const entities = apps.map(String);
    const [games, device] = await Promise.all([
      broker.snapshot({ scope: "game", entities, fields: byScope.game }, signal),
      broker.snapshot({ scope: "device", entities: ["local"], fields: byScope.device }, signal),
    ]);
    const cells = new Map<string, Map<AppId, Cell>>();
    for (const [field, row] of games.cells) {
      cells.set(field, new Map([...row].map(([entity, cell]) => [Number(entity), cell] as const)));
    }
    const own = new Map<string, CellRead>();
    for (const [field, row] of device.cells) {
      const cell = row.get("local") ?? { state: "unknown" };
      own.set(field, cell);
      cells.set(field, new Map(apps.map((app) => [app, cell] as const)));
    }
    const libraryApps = library();
    return {
      snapshot: {
        apps: libraryApps,
        fields: types,
        cells,
        loading: games.completeness === "loading" || device.completeness === "loading",
      },
      device: own,
    };
  };
}
