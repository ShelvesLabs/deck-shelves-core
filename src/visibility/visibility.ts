// The rules' live side: the device's cells read through the broker, the rule kinds from the
// registry's aliases, and one notice whenever either changes, for the triggers and the Home to
// judge again.
import type { SmartShelfSourceDescriptor } from "@deck-shelves/api";
import type { Cell, FieldType, Snapshot } from "@santojon/resolver";
import type { Broker } from "../broker/broker";
import type { EnvironmentPort } from "../ports";
import { clockOf } from "../providers/official";
import type { Registry } from "../registry/registry";
import { definitionsOf } from "../shelves/aliases";
import type { CanonicalShelf } from "../shelves/canonical";
import { DEVICE, type Judge, judge, type Windowed } from "./judge";

export interface VisibilityOptions {
  readonly registry: Registry;
  readonly broker: Broker;
  readonly environment: EnvironmentPort;
}

export type SmartEntry = Windowed & { readonly mode?: unknown };

/** What the rules judge of a shelf: its visibility tree, and a smart shelf's hours and days with
 *  its recipe. A stored shelf is judged by the hours and days its own entry holds. */
export function judgedEntry(shelf: CanonicalShelf): SmartEntry {
  const { visibility } = shelf.fields;
  if (shelf.stored === "shelf") {
    const { visibleHours, visibleDaysOfWeek } = shelf.fields;
    return { visibility, visibleHours, visibleDaysOfWeek };
  }
  const { visibleHours, visibleDaysOfWeek } = shelf;
  return { visibility, visibleHours, visibleDaysOfWeek, mode: shelf.source?.mode };
}

export interface Visibility {
  /** Settles once the device's cells have been read the first time. */
  readonly ready: Promise<void>;
  /** Whether an alias defines the rule kind. */
  known(kind: string): boolean;
  holds(tree: unknown, at?: number): boolean;
  triggers(tree: unknown, at?: number): boolean;
  nextChange(tree: unknown, at?: number): number | undefined;
  /** A smart shelf; on the Home, with its recipe's hours when it sets none. */
  shows(entry: SmartEntry, onHome?: boolean, at?: number): boolean;
  nextShowChange(entry: SmartEntry, onHome?: boolean, at?: number): number | undefined;
  /** Hears the device's readings and the rule kinds change. */
  subscribe(listener: () => void): () => void;
  teardown(): void;
}

export function visibility(o: VisibilityOptions): Visibility {
  const listeners = new Set<() => void>();
  const empty: Snapshot = { items: [DEVICE], fields: {}, cells: new Map() };
  let current: Judge = judge({}, empty);
  let followed = "";
  let stopFollowing: (() => void) | undefined;
  let turn = 0;
  let ended = false;

  const clock = (at?: number) => ({
    ...clockOf(o.environment),
    ...(at === undefined ? {} : { now: at }),
  });
  const recipeHours = (entry: SmartEntry) =>
    typeof entry.mode === "string"
      ? o.registry.find<SmartShelfSourceDescriptor>("smartSource", entry.mode)?.descriptor
          .defaultWindows
      : undefined;

  function follow(ids: readonly string[]): void {
    const text = ids.join(",");
    if (text === followed) return;
    stopFollowing?.();
    followed = text;
    stopFollowing = ids.length
      ? o.broker.subscribe({ scope: "device", entities: ["local"], fields: ids }, () => void read())
      : undefined;
  }

  async function read(): Promise<void> {
    const mine = ++turn;
    const catalog = o.broker.fields();
    const ids = [...catalog].filter(([, f]) => f.descriptor.scope === "device").map(([id]) => id);
    let cells = new Map<string, Map<number, Cell>>();
    try {
      const answer = await o.broker.snapshot({ scope: "device", entities: ["local"], fields: ids });
      cells = new Map(
        ids.map((id) => [
          id,
          new Map([[DEVICE, answer.cells.get(id)?.get("local") ?? { state: "unknown" }]]),
        ]),
      );
    } catch {
      // The cells stay unknown, which every official rule reads as the 3.x line read no reading.
    }
    if (ended || mine !== turn) return;
    const fields: Record<string, FieldType> = {};
    for (const id of ids) {
      const type = catalog.get(id)?.type;
      if (type) fields[id] = type;
    }
    current = judge(definitionsOf(o.registry).rules, { items: [DEVICE], fields, cells });
    follow(ids);
    for (const listener of [...listeners]) listener();
  }

  const stopRegistry = o.registry.subscribe((entry) => {
    if (entry.kind === "dataProvider" || entry.kind === "smartSource") void read();
  });
  const ready = read();

  return {
    ready,
    known: (kind) => current.known(kind),
    holds: (tree, at) => current.holds(tree, clock(at)),
    triggers: (tree, at) => current.triggers(tree, clock(at)),
    nextChange: (tree, at) => current.nextChange(tree, clock(at)),
    shows: (entry, onHome = false, at = undefined) =>
      current.shows(entry, clock(at), onHome ? recipeHours(entry) : undefined),
    nextShowChange: (entry, onHome = false, at = undefined) =>
      current.nextShowChange(entry, clock(at), onHome ? recipeHours(entry) : undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    teardown() {
      ended = true;
      stopRegistry();
      stopFollowing?.();
      listeners.clear();
    },
  };
}
