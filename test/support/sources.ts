// A stored source, as the core's migration reads it, turned into the Engine's source with the
// answers the reference world's providers give: collections, the tab store, the game lists and
// another plugin's sources.
import type { CompositeChild, Condition, Request, Sort, Source } from "@santojon/resolver";
import { shelfOrder, UNNAMED_PREFIX } from "../../src/shelves/resolve";
import { SOURCE_FAMILIES } from "../../src/shelves/source-rules";
import { deviceRecords, library } from "./snapshot";
import type { Stored } from "../../src/settings/values";

// The stored members a source or shelf reads, as the test shelves give them.
interface Doc extends Stored {
  id: string;
  type?: string;
  tab: string;
  sourceId: string;
  collectionId?: string;
  combine: "intersection" | "union";
  childFilter?: Condition;
  postFilter?: Condition;
  sources?: Doc[];
  filter?: { condition?: Condition; sort?: unknown; sortReverse?: unknown };
  dedupeByExactName?: boolean;
  limit: number;
  sort?: unknown;
  sortReverse?: unknown;
}

const sortOf = (keys: unknown, reverse: unknown): Sort | undefined =>
  keys === undefined
    ? undefined
    : { keys: keys as Sort["keys"], reverse: reverse as Sort["reverse"] };

function lists(): Record<string, number[] | undefined> {
  const records = deviceRecords();
  return {
    pinned_games: [...(records.storage["ds-pinned-games-v1"] ?? [])].reverse(),
    history_source: records.storage["ds-history-v1"] ?? [],
    temporary_queue_source: records.storage["ds-temp-queue-v1"] ?? [],
    session_queue_source: records.globals.__ds_session_queue ?? [],
    dynamic_collections: [],
  };
}

/** The Engine's source, or undefined for a kind whose provider the world leaves out. */
export function engineSource(stored: Doc): Source | undefined {
  const lib = library();
  switch (stored.type) {
    case "collection": {
      const id = String(stored.collectionId ?? "").trim();
      const found = lib.collections.find((c) => c.id === id || c.id === decodeURIComponent(id));
      return {
        kind: "provided",
        id,
        family: "collection",
        items: found?.appIds ?? [],
        childFilter: stored.childFilter,
      };
    }
    case "tab": {
      const tab = lib.tabs.find((t) => t.id === stored.tab || t.name === stored.tab);
      if (!tab && stored.tab !== "no-such-tab") return undefined;
      return {
        kind: "provided",
        id: stored.tab,
        family: "tab",
        items: tab?.appIds ?? [],
        childFilter: stored.childFilter,
      };
    }
    case "filter":
      return {
        kind: "filter",
        condition: stored.filter?.condition,
        sort: sortOf(stored.filter?.sort, stored.filter?.sortReverse),
      };
    case "builtin":
      return {
        kind: "provided",
        id: stored.sourceId,
        family: "list",
        items: lists()[stored.sourceId],
      };
    case "external":
      return {
        kind: "provided",
        id: stored.sourceId,
        family: "external",
        items: lib.external.sources[stored.sourceId],
      };
    case "wishlist":
    case "store":
      return {
        kind: "provided",
        id: stored.type,
        family: "online",
        items: [],
        childFilter: stored.childFilter,
      };
    case "composite": {
      const children: CompositeChild[] = [];
      for (const child of stored.sources ?? []) {
        const source = engineSource(child);
        if (!source) return undefined;
        children.push({
          source,
          sort: sortOf(child.sort, child.sortReverse),
          limit: child.limit,
          placed: child.manualOrder,
        });
      }
      return {
        kind: "composite",
        combine: stored.combine,
        children,
        childFilter: stored.childFilter,
        joinedFilter: stored.postFilter,
      };
    }
    case "smart":
      return undefined;
    default:
      return { kind: "provided", id: String(stored.type), family: "external" };
  }
}

export function engineRequest(
  shelf: Doc,
  base: Omit<Request, "source" | "limit" | "viewId">,
): Request | undefined {
  const order = shelfOrder(shelf);
  const source = engineSource(order.source as Doc);
  if (!source) return undefined;
  return {
    ...base,
    source,
    limit: shelf.limit,
    viewId: shelf.id,
    sort: order.sort,
    manualBase: order.manualBase,
    manualOrder: shelf.manualOrder,
    hidden: shelf.hiddenAppIds,
    dedupeByName: shelf.dedupeByExactName,
    unnamedPrefix: UNNAMED_PREFIX,
    families: SOURCE_FAMILIES,
  };
}
