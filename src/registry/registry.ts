// The public registry: every descriptor a plugin or the core registers, by kind, with the owner
// that holds each id. The core's own providers go through it like anyone else's.
import {
  CORE,
  OFFICIAL_DATA_PROVIDERS,
  OFFICIAL_LISTS,
  OFFICIAL_ONLINE,
  OFFICIAL_RECIPES,
  OFFICIAL_SORTS,
  RECOMMENDED_SOURCE,
} from "./official";

export type Kind =
  | "source"
  | "contextSource"
  | "smartSource"
  | "orderProvider"
  | "dataProvider"
  | "historyProvider"
  | "savedFilter"
  | "importType"
  | "exportHandler"
  | "importHandler"
  | "searchProvider"
  | "sideMenuProvider"
  | "contextProvider"
  | "widgetProvider"
  | "shelfRenderer"
  | "statisticsProvider"
  | "recommendationProvider"
  | "badgeProvider";

export interface Descriptor {
  readonly id: string;
}

export interface Entry<T extends Descriptor = Descriptor> {
  readonly kind: Kind;
  readonly owner: string;
  readonly descriptor: T;
}

export interface Refusal {
  readonly kind: Kind;
  readonly id: string;
  readonly owner: string;
  readonly reason: string;
  /** What was registered under the id then, and goes on. */
  readonly standing?: Entry;
}

/** Answers why a descriptor cannot register, or nothing when it can. */
export type Validate = (
  descriptor: Descriptor,
  owner: string,
  registry: Registry,
) => string | undefined;

export interface Registry {
  /** Registers or, for the owner of the id, replaces; a refusal registers nothing. */
  register(kind: Kind, owner: string, descriptor: Descriptor): () => void;
  list<T extends Descriptor>(kind: Kind): readonly T[];
  find<T extends Descriptor>(kind: Kind, id: string): Entry<T> | undefined;
  /** Every entry an owner holds, so a mount can be released whole. */
  owned(owner: string): readonly Entry[];
  refusals(): readonly Refusal[];
  /** Hears every entry that comes or goes. */
  subscribe(listener: (entry: Entry, present: boolean) => void): () => void;
}

// Plain and context-aware sources share their ids: a stored source names one of either.
const NAMESPACE: Partial<Record<Kind, string>> = { contextSource: "source" };
const namespaceOf = (kind: Kind) => NAMESPACE[kind] ?? kind;

const OFFICIAL: Readonly<Record<string, ReadonlySet<string>>> = {
  source: new Set([...OFFICIAL_LISTS, ...OFFICIAL_ONLINE, RECOMMENDED_SOURCE]),
  smartSource: new Set(OFFICIAL_RECIPES),
  orderProvider: OFFICIAL_SORTS,
  dataProvider: new Set(OFFICIAL_DATA_PROVIDERS),
};

export function createRegistry(validate: Partial<Record<Kind, Validate>> = {}): Registry {
  let registry: Registry;
  const tables = new Map<string, Map<string, Entry>>();
  const refused: Refusal[] = [];
  const listeners = new Set<(entry: Entry, present: boolean) => void>();
  const table = (kind: Kind) => {
    const name = namespaceOf(kind);
    let found = tables.get(name);
    if (!found) {
      found = new Map();
      tables.set(name, found);
    }
    return found;
  };
  const tell = (entry: Entry, present: boolean) => {
    for (const listener of [...listeners]) listener(entry, present);
  };

  function reasonFor(kind: Kind, owner: string, descriptor: Descriptor): string | undefined {
    if (!descriptor || typeof descriptor !== "object" || typeof descriptor.id !== "string")
      return "invalid";
    if (descriptor.id === "") return "invalid";
    const ns = namespaceOf(kind);
    if (owner !== CORE && OFFICIAL[ns]?.has(descriptor.id)) return "official";
    const held = table(kind).get(descriptor.id);
    if (held && (held.owner !== owner || held.kind !== kind)) return "taken";
    return validate[kind]?.(descriptor, owner, registry);
  }

  registry = {
    register(kind, owner, descriptor) {
      const reason = reasonFor(kind, owner, descriptor);
      if (reason) {
        const id = String(descriptor?.id ?? "");
        refused.push({ kind, id, owner, reason, standing: table(kind).get(id) });
        return () => {};
      }
      const entries = table(kind);
      const earlier = entries.get(descriptor.id);
      const entry: Entry = { kind, owner, descriptor };
      entries.set(descriptor.id, entry);
      if (earlier) tell(earlier, false);
      tell(entry, true);
      return () => {
        if (entries.get(descriptor.id) !== entry) return;
        entries.delete(descriptor.id);
        tell(entry, false);
      };
    },
    list<T extends Descriptor>(kind: Kind) {
      return [...table(kind).values()].filter((e) => e.kind === kind).map((e) => e.descriptor as T);
    },
    find<T extends Descriptor>(kind: Kind, id: string) {
      const entry = table(kind).get(id);
      return entry && namespaceOf(entry.kind) === namespaceOf(kind)
        ? (entry as Entry<T>)
        : undefined;
    },
    owned(owner) {
      return [...tables.values()].flatMap((t) => [...t.values()].filter((e) => e.owner === owner));
    },
    refusals: () => [...refused],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return registry;
}
