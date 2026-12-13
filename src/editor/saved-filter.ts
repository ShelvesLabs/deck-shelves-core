// What the filter dialogs and the panel's filter rows read of a saved filter: its summary line and
// the drafts a shelf made from it opens on.
import { type Condition, type ConditionGroup, isBounded } from "../conditions";
import { filterQuery } from "../shelves/saved-filters";
import { shelfDraftOf, smartDraftOf } from "./templates";

type Doc = Record<string, unknown>;

/** The games a filter's count reads at most, and the cards its previews draw. */
export const FILTER_COUNT_LIMIT = 500;
export const FILTER_CARDS = 20;

const SUMMARY_LENGTH = 60;

/** The words the summary joins with and the line of a filter without conditions. */
export interface SummaryWords {
  readonly and: string;
  readonly or: string;
  readonly all: string;
}

const isList = (tree: Condition): tree is ConditionGroup =>
  "conditions" in tree && Array.isArray((tree as ConditionGroup).conditions);

// The top conditions and how they join; a lone condition, a negated group and a weighted or count
// group are a list of one.
function topOf(tree: Condition | undefined): { list: readonly Condition[]; any: boolean } {
  if (!tree) return { list: [], any: false };
  if (!isList(tree) || isBounded(tree) || tree.negate) return { list: [tree], any: false };
  return { list: tree.conditions, any: tree.match === "any" };
}

const cutAt = (text: string, max: number) => {
  const points = Array.from(text);
  return points.length <= max
    ? text
    : `${points
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`;
};

/** The headers of the condition's top conditions, joined as its group joins them, cut at 60
 *  characters; a smart filter's recipe name first. */
export function filterSummary(
  condition: Condition | undefined,
  header: (condition: Condition) => string,
  words: SummaryWords,
  recipe?: string,
): string {
  const { list, any } = topOf(condition);
  const joined = list.map(header).join(` ${any ? words.or : words.and} `);
  const line = [recipe, joined || (recipe ? "" : words.all)].filter(Boolean).join(" · ");
  return cutAt(line, SUMMARY_LENGTH);
}

// The query's source as a new shelf stores it: a filter source keeps no sort of its own.
function draftSource(filter: Doc): Doc {
  const source = filterQuery(filter);
  if (source.type !== "filter") return source;
  const { sort: _, ...rest } = source.filter as Doc;
  return { type: "filter", filter: rest };
}

/** A new shelf on a saved filter's query, titled by its name, with no sort. */
export function shelfFromFilter(filter: Doc, random: () => number): Doc {
  return shelfDraftOf(String(filter.name ?? ""), draftSource(filter), random);
}

/** A new smart shelf on a saved smart filter's recipe, titled by its name; the editor applies the
 *  rest of its fields as the smart filter bar does. */
export function smartFromFilter(filter: Doc, random: () => number): Doc {
  return smartDraftOf(String(filter.mode ?? "custom"), String(filter.name ?? ""), random);
}

/** A preview source as one value of the dialog's list: `library`, `collection:<id>`,
 *  `tab:<id>`, `wishlist` or `store`. */
const VALUES: Readonly<Record<string, (source: Doc) => string>> = {
  collection: (source) => `collection:${String(source.collectionId ?? "")}`,
  tab: (source) => `tab:${String(source.tab ?? "")}`,
  wishlist: () => "wishlist",
  store: () => "store",
};

export function sourceValue(source: Doc | undefined): string {
  const value = VALUES[String(source?.type)];
  return source && value ? value(source) : "library";
}

/** The preview source a value of the list stands for; none for the library. */
export function sourceOfValue(value: string): Doc | undefined {
  if (value === "wishlist" || value === "store") return { type: value };
  const [kind, ...rest] = value.split(":");
  const id = rest.join(":");
  if (kind === "collection") return { type: "collection", collectionId: id };
  if (kind === "tab" && id) return { type: "tab", tab: id };
  return undefined;
}

export const isOnlineValue = (value: string) => value === "wishlist" || value === "store";
