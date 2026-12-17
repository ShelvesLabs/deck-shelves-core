// The migrations that bring a document to the current version. Those of version 2 work on the
// earlier line's filter trees, which the one of version 3 then converts.
import { convertTrees } from "./convert";
import { promotedToAdvanced } from "./level";
import { readRetired } from "./retired";
import { fieldsOf } from "./table";
import { type Doc, isFiniteNumber, isRecord } from "./values";

// The version the migrations produce; a document with a higher one is left untouched.
export const SCHEMA_VERSION = 3;

// The clock of an entity that was never stamped, so that two devices' copies tie.
export const BACKFILL_CLOCK = 1;

const HIDDEN_GAMES_EXCLUDE = { type: "hidden", inverted: false, params: { mode: "exclude" } };

function firstOfEach(entities: unknown): unknown {
  if (!Array.isArray(entities)) return entities;
  const seen = new Set<unknown>();
  return entities.filter((entity) => {
    const id = isRecord(entity) ? entity.id : undefined;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function withClocks(entities: unknown): unknown {
  if (!Array.isArray(entities)) return entities;
  return entities.map((entity) =>
    isRecord(entity) && !isFiniteNumber(entity.updatedAt)
      ? { ...entity, updatedAt: BACKFILL_CLOCK }
      : entity,
  );
}

function holdsHiddenGames(items: unknown): boolean {
  if (!Array.isArray(items)) return false;
  return items.some(
    (item) =>
      isRecord(item) &&
      (item.type === "hidden" || (isRecord(item.params) && holdsHiddenGames(item.params.items))),
  );
}

// The group with the hidden-games condition, or undefined when it needs none or cannot take it.
function withHiddenGamesExcluded(group: unknown): Doc | undefined {
  if (group === undefined) return { mode: "and", items: [structuredClone(HIDDEN_GAMES_EXCLUDE)] };
  if (!isRecord(group) || !Array.isArray(group.items) || holdsHiddenGames(group.items)) {
    return undefined;
  }
  const condition = structuredClone(HIDDEN_GAMES_EXCLUDE);
  if (group.mode !== "or" || group.items.length === 0) {
    return { ...group, items: [...group.items, condition] };
  }
  const merged = { type: "merge", inverted: false, params: { mode: "or", items: group.items } };
  return { ...group, mode: "and", items: [merged, condition] };
}

// Once, below version 2: smart shelves made before the condition existed get it, one tick newer
// than their copy on other devices and older than any real edit.
function excludeHiddenGames(smartShelves: unknown): unknown {
  if (!Array.isArray(smartShelves)) return smartShelves;
  return smartShelves.map((smart) => {
    if (!isRecord(smart)) return smart;
    const filterGroup = withHiddenGamesExcluded(smart.filterGroup);
    if (!filterGroup) return smart;
    const clock = isFiniteNumber(smart.updatedAt) ? smart.updatedAt : 0;
    return { ...smart, filterGroup, updatedAt: clock + 1 };
  });
}

function recentTabAsFilter(shelves: unknown): unknown {
  if (!Array.isArray(shelves)) return shelves;
  return shelves.map((shelf) =>
    isRecord(shelf) &&
    isRecord(shelf.source) &&
    shelf.source.type === "tab" &&
    shelf.source.tab === "recent"
      ? { ...shelf, source: { type: "filter", filter: { sort: "recent" } } }
      : shelf,
  );
}

// Below version 3, a setting under its earlier name keeps its value.
function renamedSettings(doc: Doc): Doc {
  const { forceCssLoaderThemes, ...rest } = doc;
  return typeof forceCssLoaderThemes === "boolean"
    ? { ...rest, forceThemeCss: forceCssLoaderThemes }
    : rest;
}

// Every load: repeated shelf and smart shelf ids removed, the first kept, and missing clocks
// backfilled on every entity, the tombstones and the preferences.
function deduplicatedAndBackfilled(doc: Doc): Doc {
  const next: Doc = { ...doc };
  for (const name of fieldsOf("syncList")) {
    if (!(name in next)) continue;
    const entities =
      name === "shelves" || name === "smartShelves" ? firstOfEach(next[name]) : next[name];
    next[name] = withClocks(entities);
  }
  if (!isRecord(next.syncTombstones)) next.syncTombstones = {};
  if (!isFiniteNumber(next.preferencesUpdatedAt)) next.preferencesUpdatedAt = BACKFILL_CLOCK;
  return next;
}

// Brings a read document to the current version; idempotent.
export function migrate(doc: Doc): Doc {
  const version = isFiniteNumber(doc.schemaVersion) ? doc.schemaVersion : 0;
  if (version > SCHEMA_VERSION) return doc;
  let next = deduplicatedAndBackfilled(doc);
  if (version < 2 && "smartShelves" in next) {
    next.smartShelves = excludeHiddenGames(next.smartShelves);
  }
  if ("shelves" in next) next.shelves = recentTabAsFilter(next.shelves);
  if (version < 3) next = promotedToAdvanced(convertTrees(readRetired(renamedSettings(next))));
  next.schemaVersion = SCHEMA_VERSION;
  return next;
}
