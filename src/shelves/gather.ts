// One broker snapshot for a set of apps, as the Engine reads it: the game fields asked for of each
// app, and those device fields repeated on every app, so a condition on the device reads like any
// other. Every field of the catalog keeps its type, gathered or not.
import type { Cell, FieldType, ItemId, Roles, Snapshot } from "@santojon/resolver";
import type { Broker, BrokerSnapshot, CellRead } from "../broker/broker";

export interface Gathered {
  readonly snapshot: Snapshot;
  /** The device's own cells, by field id. */
  readonly device: ReadonlyMap<string, CellRead>;
}

/** `fields` names what to gather; every field of the catalog without it. */
export type Gather = (
  apps: readonly ItemId[],
  signal?: AbortSignal,
  fields?: ReadonlySet<string>,
) => Promise<Gathered>;

/** The official fields behind the Engine's own rules: same-name shortcuts of one launcher stay
 *  once, and hidden games stay out of collections and tabs. */
export const ROLES: Roles = {
  name: "game.name",
  hidden: "game.hidden",
  added: "game.nonSteam",
  group: "game.launcher",
};

// The device's fields are one entity's, so all of them are read; only those asked for are put on
// every app.
function catalogOf(broker: Broker, wanted: (id: string) => boolean) {
  const game: string[] = [];
  const device: string[] = [];
  const types: Record<string, FieldType> = {};
  for (const [id, field] of broker.fields()) {
    types[id] = field.type;
    if (field.descriptor.scope === "device") device.push(id);
    else if (wanted(id)) game.push(id);
  }
  return { game, device, types };
}

// Each of these runs for every field of every gathering, over the whole library: the cells go
// straight into the map, with no list of pairs made on the way.
function byApp(row: ReadonlyMap<string, CellRead>): Map<ItemId, Cell> {
  const cells = new Map<ItemId, Cell>();
  row.forEach((cell, entity) => {
    cells.set(Number(entity), cell);
  });
  return cells;
}

function onEach(apps: readonly ItemId[], cell: CellRead): Map<ItemId, Cell> {
  const cells = new Map<ItemId, Cell>();
  for (const app of apps) cells.set(app, cell);
  return cells;
}

// The device's cells, each also put on every app when asked for.
function onEveryApp(
  device: BrokerSnapshot,
  apps: readonly ItemId[],
  wanted: (id: string) => boolean,
  cells: Map<string, Map<ItemId, Cell>>,
): Map<string, CellRead> {
  const own = new Map<string, CellRead>();
  for (const [field, row] of device.cells) {
    const cell = row.get("local") ?? { state: "unknown" };
    own.set(field, cell);
    if (wanted(field)) cells.set(field, onEach(apps, cell));
  }
  return own;
}

export function gatherer(broker: Broker, library: () => readonly ItemId[]): Gather {
  return async (apps, signal, fields) => {
    const wanted = (id: string) => !fields || fields.has(id);
    const byScope = catalogOf(broker, wanted);
    const entities = apps.map(String);
    const [games, device] = await Promise.all([
      broker.snapshot({ scope: "game", entities, fields: byScope.game }, signal),
      broker.snapshot({ scope: "device", entities: ["local"], fields: byScope.device }, signal),
    ]);
    const cells = new Map([...games.cells].map(([field, row]) => [field, byApp(row)] as const));
    const own = onEveryApp(device, apps, wanted, cells);
    const libraryApps = library();
    return {
      snapshot: {
        items: libraryApps,
        fields: byScope.types,
        cells,
        roles: ROLES,
        loading: games.completeness === "loading" || device.completeness === "loading",
      },
      device: own,
    };
  };
}
