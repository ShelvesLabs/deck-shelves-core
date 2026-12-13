// The official filter types and sort keys, as the `game` provider's aliases: the game criteria,
// each id from its key, and the core's own types, the game lists' tags and the groups a composite
// stores in its options.
import type { AliasCondition, FilterAlias, SortAlias } from "@deck-shelves/api";
import type { FilterDefinition, SortDefinition } from "@santojon/resolver";
import { FILTERS, SORTS } from "@open-gaming-tools/game-criteria";

// The game criteria's fields as the Engine reads a schema, for the shelves' requests.
export { SCHEMA as CRITERIA_SCHEMA } from "@open-gaming-tools/game-criteria";

const PASSES: AliasCondition = { match: "all", conditions: [] };

// A missing or empty list of tags keeps every app, as an editor left blank does.
const CUSTOM_TAGS: FilterAlias = {
  filterType: "customTags",
  condition: {
    option: "tags",
    ifMissing: PASSES,
    ifEmpty: PASSES,
    otherwise: {
      field: "game.customTags",
      operator: "hasAnyOf",
      value: { option: "tags" },
      ifUnknown: false,
    },
  },
};

// Games outside the library, from an online source, carry these too.
const GROUPS: readonly FilterAlias[] = [
  {
    filterType: "weightedFilter",
    condition: {
      match: "weighted",
      conditions: { option: "conditions" },
      weights: { option: "weights" },
      threshold: { option: "threshold", default: 1 },
    },
    joined: true,
  },
  {
    filterType: "priorityFilter",
    condition: { match: "any", conditions: { option: "conditions" } },
    joined: true,
  },
  {
    filterType: "exclusionGroup",
    condition: { match: "any", conditions: { option: "conditions" }, negate: true },
    joined: true,
  },
];

function filterAlias([filterType, { condition, joined }]: [string, FilterDefinition]): FilterAlias {
  return joined ? { filterType, condition, joined } : { filterType, condition };
}

function sortAlias([sortKey, { parts }]: [string, SortDefinition]): SortAlias {
  return { sortKey, parts };
}

// The catalog's order, with the game lists' tags after the size range and the groups last.
function filterAliases(): FilterAlias[] {
  const common = Object.entries(FILTERS).map(filterAlias);
  const at = common.findIndex((a) => a.filterType === "installedSizeRange") + 1;
  return [...common.slice(0, at), CUSTOM_TAGS, ...common.slice(at), ...GROUPS];
}

const FILTER_ALIASES = filterAliases();

/** The orders every source has, which the Engine knows and no alias defines. */
export const ORDERS = ["manual", "random", "source_order"] as const;

/** The key a source or the manual sort orders by name with. */
export const NAME_SORT = { keys: "alphabetical" } as const;

export const OFFICIAL_ALIASES: readonly (FilterAlias | SortAlias)[] = [
  ...FILTER_ALIASES,
  ...Object.entries(SORTS).map(sortAlias),
];

export const OFFICIAL_FILTER_TYPES: readonly string[] = FILTER_ALIASES.map((a) => a.filterType);
export const OFFICIAL_SORT_KEYS: readonly string[] = [...Object.keys(SORTS), ...ORDERS];
