// One broker snapshot for a set of apps, as the Engine reads it: every game field of each app, and
// each device field repeated on every app, so a condition on the device reads like any other.
import type { Cell, FieldType, ItemId, Roles, Snapshot } from "@santojon/resolver";
import type { Broker, CellRead } from "../broker/broker";

export interface Gathered {
  readonly snapshot: Snapshot;
  /** The device's own cells, by field id. */
  readonly device: ReadonlyMap<string, CellRead>;
}

export type Gather = (apps: readonly ItemId[], signal?: AbortSignal) => Promise<Gathered>;

/** The official fields behind the Engine's own rules: same-name shortcuts of one launcher stay
 *  once, and hidden games stay out of collections and tabs. */
export const ROLES: Roles = {
  name: "game.name",
  hidden: "game.hidden",
  added: "game.nonSteam",
  group: "game.launcher",
};

export function gatherer(broker: Broker, library: () => readonly ItemId[]): Gather {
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
    const cells = new Map<string, Map<ItemId, Cell>>();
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
        items: libraryApps,
        fields: types,
        cells,
        roles: ROLES,
        loading: games.completeness === "loading" || device.completeness === "loading",
      },
      device: own,
    };
  };
}
