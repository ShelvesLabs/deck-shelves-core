// A stored shelf to a result: every source and recipe is asked through the public registry, the
// data comes in one snapshot of the broker, and the Engine chooses and orders the apps.
import type {
  ContextAwareShelfSourceDescriptor,
  OrderProviderDescriptor,
  SmartShelfSourceDescriptor,
} from "@deck-shelves/api";
import {
  type ItemId,
  type CompositeChild,
  type Condition,
  type Definitions,
  passing,
  type ProvidedSource,
  type Request,
  type Result,
  resolve,
  type Snapshot,
  type Sort,
  type Source,
  sortIds,
} from "@santojon/resolver";
import type { EnvironmentPort, LibraryPort } from "../ports";
import { NAME_SORT, ORDERS } from "../providers/definitions";
import { clockOf } from "../providers/official";
import type { Registry } from "../registry/registry";
import { RETIRED_MODES } from "../settings/retired";
import { definitionsOf } from "./aliases";
import type { RecipeAnswers } from "./answers";
import type { Gather } from "./gather";

// A stored shelf as the settings reader left it; each member is checked where it is read.
// biome-ignore lint/suspicious/noExplicitAny: the document's shapes are validated by its reader
type Doc = Record<string, any>;

export interface ShelfResolverOptions {
  readonly registry: Registry;
  readonly library: LibraryPort;
  readonly environment: EnvironmentPort;
  readonly gather: Gather;
  readonly seed: () => number;
  /** How long an order provider may take. */
  readonly orderTimeout?: number;
  /** The recipes' answers kept per shelf; every resolution asks again without it. */
  readonly answers?: RecipeAnswers;
  /** The account the kept answers belong to. */
  readonly account?: () => string;
}

export interface ResolveOptions {
  readonly signal?: AbortSignal;
  readonly focusedAppid?: number | null;
  /** The document's option that removes same-name duplicates on every shelf. */
  readonly globalDedupe?: boolean;
}

export interface ShelfResolver {
  /** A shelf of the document's `shelves`. */
  resolveShelf(shelf: Doc, options?: ResolveOptions): Promise<Result>;
  /** A smart shelf of the document's `smartShelves`. */
  resolveSmartShelf(smart: Doc, options?: ResolveOptions): Promise<Result>;
}

const MAX_MODES = 5;
const MINUTE = 60_000;
// Friends' activity changes from one minute to the next.
const NEVER_KEPT = new Set(["friends_playing"]);
const EVERY_SOURCE_ORDER = new Set<string>(ORDERS);
/** Same-name removal compares a game with no known name as `App <id>`, as the 3.x line did. */
export const UNNAMED_PREFIX = "App ";

type Answer = { items?: readonly ItemId[]; state?: "error" };

const sortOf = (keys: unknown, reverse: unknown): Sort | undefined =>
  keys === undefined || keys === null
    ? undefined
    : { keys: keys as Sort["keys"], reverse: reverse as Sort["reverse"] };
const keysOf = (sort: Sort | undefined): string[] =>
  sort ? (Array.isArray(sort.keys) ? [...sort.keys] : [sort.keys as string]) : [];
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const field = (id: string, operator: string, value?: unknown): Condition =>
  value === undefined ? { field: id, operator } : { field: id, operator, value };

/**
 * The sorts a stored shelf asks the Engine for: the shelf is manual when its sort or a filter's own
 * sort is; a manual shelf stands on its base with the base's reverse (by name unless set, and a
 * composite in its combined order), and a filter's own sort becomes that base. A filter orders by
 * its own sort, else by the shelf's.
 */
export function shelfOrder(shelf: Doc): { sort?: Sort; manualBase?: Sort; source: Doc } {
  const source = (shelf.source as Doc | undefined) ?? {};
  const filter = source.type === "filter";
  const manual = (sort: unknown) => keysOf(sortOf(sort, false))[0] === "manual";
  if (manual(shelf.sort) || (filter && manual(source.filter?.sort))) {
    const base = shelf.manualBaseSort ?? (source.type === "composite" ? undefined : "alphabetical");
    return {
      sort: { keys: "manual" },
      manualBase: sortOf(base, shelf.manualBaseSortReverse),
      source: filter ? { ...source, filter: { ...source.filter, sort: base } } : source,
    };
  }
  // Reverse flags need a sort to reverse: the shelf's, or a filter's own.
  const named = shelf.sort ?? (filter ? source.filter?.sort : undefined);
  return { sort: sortOf(named, shelf.sortReverse), source };
}

// The client's own tabs, as conditions on the official fields.
const STEAM_GAME: Condition = {
  match: "all",
  conditions: [
    field("game.nonSteam", "equals", false),
    {
      match: "any",
      conditions: [field("game.kind", "isAnyOf", ["game"]), field("game.kind", "isUnknown")],
    },
  ],
};
const BUILT_IN_TABS: Readonly<Record<string, Condition | null>> = {
  all: null,
  all_games: null,
  allgames: null,
  favorites: field("game.favorite", "equals", true),
  hidden: field("game.hidden", "equals", true),
  nonsteam: field("game.nonSteam", "equals", true),
  epic: field("game.nonSteam", "equals", true),
  gog: field("game.nonSteam", "equals", true),
  installed: { match: "all", conditions: [field("game.installed", "equals", true), STEAM_GAME] },
  great_on_deck: {
    match: "all",
    conditions: [field("game.installed", "equals", true), STEAM_GAME],
  },
};

const slug = (tab: string) =>
  (tab.startsWith("/") ? (tab.split("/").pop() ?? tab) : tab)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

// One new app from each answer in turn.
function interleave(groups: readonly (readonly ItemId[])[]): ItemId[] {
  const seen = new Set<ItemId>();
  const out: ItemId[] = [];
  const longest = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < longest; i++) {
    for (const group of groups) {
      const id = group[i];
      if (id !== undefined && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

// Waits for a provider's answer, which may come at once, as a promise, or throw.
async function answerOf(call: () => unknown): Promise<Answer> {
  try {
    const ids = await call();
    if (!Array.isArray(ids)) return { state: "error" };
    return { items: ids.filter((id): id is ItemId => finite(id)) };
  } catch {
    return { state: "error" };
  }
}

export function shelfResolver(options: ShelfResolverOptions): ShelfResolver {
  const { registry, library, environment } = options;
  const orderTimeout = options.orderTimeout ?? 10_000;

  interface Pass {
    readonly shelfId: string;
    readonly signal?: AbortSignal;
    readonly focusedAppid: number | null;
    readonly fetch: number;
    readonly limitOf: number;
    /** Each provider's answer, by the stored source object that asked it. */
    readonly answers: Map<object, Answer>;
    readonly asking: Promise<void>[];
  }

  function askSource(stored: Doc, pass: Pass) {
    const id = String(stored.sourceId ?? "");
    const entry = registry.find<ContextAwareShelfSourceDescriptor>("source", id);
    if (!entry) return;
    const d = entry.descriptor;
    const context = { focusedAppid: pass.focusedAppid, shelfId: pass.shelfId };
    pass.asking.push(
      answerOf(() =>
        entry.kind === "contextSource"
          ? d.resolve(pass.fetch, undefined, context, pass.signal)
          : d.resolve(pass.fetch),
      ).then((answer) => {
        // An answer that settles after its provider left counts as none.
        const current = registry.find("source", id) === entry;
        pass.answers.set(stored, current ? answer : { state: "error" });
      }),
    );
  }

  function recipeFor(mode: string): { d: SmartShelfSourceDescriptor; params?: Doc } | undefined {
    const entry = registry.find<SmartShelfSourceDescriptor>("smartSource", mode);
    if (entry) return { d: entry.descriptor };
    const retired = RETIRED_MODES[mode];
    const replaced =
      retired && registry.find<SmartShelfSourceDescriptor>("smartSource", retired.mode);
    return replaced ? { d: replaced.descriptor, params: retired.params } : undefined;
  }

  function askSmart(smart: Doc, pass: Pass) {
    const modes = [...new Set([smart.mode, ...(smart.compositeModes ?? [])])]
      .filter((m): m is string => typeof m === "string")
      .slice(0, MAX_MODES);
    const recipes = modes.map(recipeFor);
    if (recipes.some((r) => !r)) return;
    const stored: Doc = smart.smartParams ?? {};
    const wants = smart.condition !== undefined || smart.sort !== undefined;
    const limit = wants ? Math.max(pass.limitOf * 4, 200) : pass.limitOf;
    const context = { focusedAppid: pass.focusedAppid, shelfId: pass.shelfId };
    const interval = finite(smart.refreshIntervalMinutes) ? smart.refreshIntervalMinutes : 60;
    const account = options.account?.() ?? "";
    const kept = options.answers;
    pass.asking.push(
      Promise.all(
        recipes.map(async (r, i) => {
          const found = r as { d: SmartShelfSourceDescriptor; params?: Doc };
          const params: Record<string, number> = { ...(found.d.defaultParams ?? {}) };
          for (const [k, v] of Object.entries({ ...found.params, ...stored }))
            if (finite(v)) params[k] = v;
          const childShelf = modes.length > 1 ? `${pass.shelfId}:${modes[i]}` : pass.shelfId;
          const key = { account, shelfId: childShelf, mode: modes[i] as string, limit, params };
          const keeps = kept && !NEVER_KEPT.has(found.d.id);
          if (keeps) {
            await kept.ready;
            const reused = kept.reuse(key, interval * MINUTE);
            if (reused) return { items: [...reused] } as Answer;
          }
          const resolveWith = found.d.resolve as (
            limit: number,
            params: Record<string, number>,
            context: object,
          ) => unknown;
          const answer = await answerOf(() =>
            resolveWith.call(found.d, limit, params, { ...context, shelfId: childShelf }),
          );
          // An answer asked for another account, or for a request given up, is not kept.
          const current = !pass.signal?.aborted && (options.account?.() ?? "") === account;
          if (keeps && answer.items && current) kept.keep(key, answer.items);
          return answer;
        }),
      ).then((answers) => {
        if (answers.some((a) => a.state)) {
          const kept = answers.filter((a) => a.items).map((a) => a.items as ItemId[]);
          pass.answers.set(smart, kept.length ? { items: interleave(kept) } : { state: "error" });
          return;
        }
        const groups = answers.map((a) => a.items as ItemId[]);
        const apps =
          smart.compositeCombine === "intersection"
            ? (groups[0] ?? []).filter((id) => groups.every((g) => g.includes(id)))
            : interleave(groups);
        pass.answers.set(smart, { items: apps });
      }),
    );
  }

  // The first pass asks every provider the stored source names.
  function ask(stored: Doc | undefined, pass: Pass, depth = 0) {
    if (!stored || typeof stored !== "object" || depth > 8) return;
    if (stored.type === "builtin" || stored.type === "external") askSource(stored, pass);
    else if (stored.type === "smart") askSmart(stored, pass);
    else if (stored.type === "composite")
      for (const child of stored.sources ?? []) ask(child, pass, depth + 1);
  }

  // The second pass builds the Engine's source from the answers and the snapshot.
  function toSource(
    stored: Doc | undefined,
    pass: Pass & { snapshot: Snapshot; definitions: Definitions },
    depth = 0,
  ): Source {
    const read = (c: unknown) => (c === undefined ? undefined : (c as Condition));
    const missing = (id: string): ProvidedSource => ({ kind: "provided", id, family: "external" });
    if (!stored || typeof stored !== "object" || depth > 8) return missing("source");
    switch (stored.type) {
      case "collection": {
        const id = String(stored.collectionId ?? "").trim();
        let decoded = id;
        try {
          decoded = decodeURIComponent(id);
        } catch {}
        const found = library.collections().find((c) => c.id === id || c.id === decoded);
        return {
          kind: "provided",
          id,
          family: "collection",
          items: found?.appIds ?? [],
          childFilter: read(stored.childFilter),
        };
      }
      case "tab":
        return tabSource(String(stored.tab ?? "").trim(), read(stored.childFilter), pass);
      case "filter":
        return {
          kind: "filter",
          condition: read(stored.filter?.condition),
          sort: sortOf(stored.filter?.sort, stored.filter?.sortReverse),
        };
      case "builtin":
      case "external": {
        const answer = pass.answers.get(stored);
        const family = stored.type === "builtin" ? "list" : "external";
        const id = String(stored.sourceId ?? "");
        return answer
          ? { kind: "provided", id, family, ...answer }
          : { kind: "provided", id, family };
      }
      case "smart": {
        const answer = pass.answers.get(stored);
        const id = String(stored.mode ?? "");
        return answer
          ? { kind: "provided", id, family: "smart", ...answer, condition: read(stored.condition) }
          : { kind: "provided", id, family: "smart" };
      }
      case "wishlist":
      case "store":
        return {
          kind: "provided",
          id: stored.type,
          family: "online",
          items: [],
          childFilter: read(stored.childFilter),
        };
      case "composite": {
        const children: CompositeChild[] = (stored.sources ?? []).map((child: Doc) => ({
          source: toSource(child, pass, depth + 1),
          sort: sortOf(child.sort, child.sortReverse),
          limit: child.limit,
          placed: child.manualOrder,
        }));
        return {
          kind: "composite",
          combine: stored.combine === "intersection" ? "intersection" : "union",
          children,
          childFilter: read(stored.childFilter),
          joinedFilter: read(stored.postFilter),
        };
      }
      default:
        return missing(String(stored.type ?? ""));
    }
  }

  function tabSource(
    tab: string,
    childFilter: Condition | undefined,
    pass: { snapshot: Snapshot; definitions: Definitions },
  ): Source {
    const { snapshot, definitions } = pass;
    const tabs = library.tabs();
    const own =
      tabs.find((t) => t.id === tab) ??
      tabs.find((t) => t.name === tab) ??
      tabs.find((t) => t.path === tab);
    if (own) return { kind: "provided", id: tab, family: "tab", items: own.appIds, childFilter };
    const key = slug(tab);
    if (!(key in BUILT_IN_TABS))
      return { kind: "provided", id: tab, family: "tab", items: [], childFilter };
    const condition = BUILT_IN_TABS[key] ?? undefined;
    const clock = clockOf(environment);
    const ctx = { snapshot, definitions, seed: 0, viewId: "", clock };
    // A built-in tab lists its apps by name; the Engine keeps one of its same-name shortcuts after
    // the shelf's sort.
    const apps = sortIds(passing(condition, snapshot.items, snapshot, clock), NAME_SORT, ctx);
    return {
      kind: "provided",
      id: tab,
      family: "tab",
      items: apps,
      childFilter,
      keepsHidden: key === "hidden",
    };
  }

  // The orders of the sort keys that name an order provider, asked before the Engine sorts.
  async function ordersFor(
    keys: string[],
    apps: ItemId[],
    snapshot: Snapshot,
    definitions: Definitions,
    signal?: AbortSignal,
  ) {
    const orders: Record<string, ItemId[]> = {};
    await Promise.all(
      [...new Set(keys)]
        .filter(
          (key) =>
            !EVERY_SOURCE_ORDER.has(key) && !definitions.sorts?.[key] && !(key in snapshot.fields),
        )
        .map(async (key) => {
          const entry = registry.find<OrderProviderDescriptor>("orderProvider", key);
          if (!entry) return;
          const controller = new AbortController();
          const stop = () => controller.abort();
          signal?.addEventListener("abort", stop);
          let cancelTimer = () => {};
          const timedOut = new Promise<undefined>((resolve) => {
            cancelTimer = environment.timers.set(orderTimeout, () => {
              controller.abort();
              resolve(undefined);
            });
          });
          try {
            const order = await Promise.race([
              Promise.resolve(entry.descriptor.order(apps, controller.signal)),
              timedOut,
            ]);
            if (
              Array.isArray(order) &&
              !controller.signal.aborted &&
              registry.find("orderProvider", key) === entry
            )
              orders[key] = order.filter(finite);
          } catch {
          } finally {
            cancelTimer();
            signal?.removeEventListener("abort", stop);
          }
        }),
    );
    return orders;
  }

  function sortKeys(shelf: Doc, source: Doc | undefined): string[] {
    const out = [
      ...keysOf(sortOf(shelf.sort, shelf.sortReverse)),
      ...keysOf(sortOf(shelf.manualBaseSort, false)),
    ];
    const walk = (s: Doc | undefined, depth = 0) => {
      if (!s || depth > 8) return;
      out.push(...keysOf(sortOf(s.filter?.sort, false)), ...keysOf(sortOf(s.sort, false)));
      for (const child of s.sources ?? []) walk(child, depth + 1);
    };
    walk(source);
    return out;
  }

  async function run(shelf: Doc, stored: Doc, o: ResolveOptions = {}): Promise<Result> {
    const order = shelfOrder({ ...shelf, source: stored });
    const { source } = order;
    const limit = finite(shelf.limit) ? shelf.limit : 20;
    const pass = {
      shelfId: String(shelf.id ?? ""),
      signal: o.signal,
      focusedAppid: o.focusedAppid ?? null,
      fetch: Math.min(Math.max(limit * 4, 200), 600),
      limitOf: limit,
      answers: new Map<object, Answer>(),
      asking: [] as Promise<void>[],
    };
    ask(source, pass);
    await Promise.all(pass.asking);
    const libraryApps = library.apps().map((a) => a.appId);
    const provided = [...pass.answers.values()].flatMap((a) => a.items ?? []);
    const candidates = [...new Set([...libraryApps, ...provided])];
    const { snapshot } = await options.gather(candidates, o.signal);
    const definitions = definitionsOf(registry);
    const engineSource = toSource(source, { ...pass, snapshot, definitions });
    const orders = await ordersFor(
      sortKeys(shelf, source),
      candidates,
      snapshot,
      definitions,
      o.signal,
    );
    const request: Request = {
      source: engineSource,
      limit,
      sort: order.sort,
      manualOrder: shelf.manualOrder,
      manualBase: order.manualBase,
      hidden: shelf.hiddenAppIds,
      dedupeByName: shelf.dedupeByExactName === true || o.globalDedupe === true,
      unnamedPrefix: UNNAMED_PREFIX,
      viewId: pass.shelfId,
      seed: options.seed(),
      clock: clockOf(environment),
      orders,
      definitions,
      nameSort: NAME_SORT,
    };
    return resolve(request, snapshot);
  }

  return {
    resolveShelf: (shelf, o) => run(shelf, shelf.source, o),
    resolveSmartShelf: (smart, o) =>
      run(
        smart,
        {
          type: "smart",
          mode: smart.mode,
          smartParams: smart.smartParams,
          condition: smart.condition,
          compositeModes: smart.compositeModes,
          compositeCombine: smart.compositeCombine,
          sort: smart.sort,
          refreshIntervalMinutes: smart.refreshIntervalMinutes,
        },
        o,
      ),
  };
}
