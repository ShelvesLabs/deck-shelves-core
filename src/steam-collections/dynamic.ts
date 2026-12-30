// A shelf as the filter of a Steam dynamic collection, when the collection would hold the games
// the shelf finds and no other; otherwise why not. Nothing is dropped, widened or guessed: a
// dynamic collection reads the whole library, so only a shelf that does the same has one.
import type { Condition } from "../conditions";
import { asList, isGroup } from "../editor/conditions";
import type {
  SteamCollectionChoice,
  SteamCollectionFeature,
  SteamCollectionFilter,
} from "../ports";

type Doc = Record<string, unknown>;
type Choice<T> = SteamCollectionChoice<T>;

/** Why a shelf has no dynamic collection of the same games. */
export type NoPair =
  | {
      readonly why: "smart" | "source" | "unfiltered" | "joined" | "hidden" | "added" | "same-name";
    }
  /** A condition Steam has no filter for, by its filter type when it has one. */
  | { readonly why: "filter"; readonly type?: string };

export type Translation =
  | { readonly ok: true; readonly filter: SteamCollectionFilter }
  | ({ readonly ok: false } & NoPair);

export interface ShelfFacts {
  /** A smart shelf: its games come from a recipe. */
  readonly smart: boolean;
  /** Same-name games are removed on every shelf. */
  readonly dedupeAll: boolean;
  /** Games were placed by hand that its filters do not find. */
  readonly added?: boolean;
}

type Pair = (options: Doc) => SteamCollectionFilter | undefined;
type Features = Readonly<Record<string, SteamCollectionFeature>>;

const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const feature = (name: SteamCollectionFeature): SteamCollectionFilter => ({
  features: { all: [name] },
});

// Steam's rating filters each take a rating and the ones above it, so only these sets of levels,
// sorted, pick the same games. A set with `unknown` has none: Steam's takes every app not rated
// unsupported, and a shelf leaves out the ones the library gives no rating for.
const ratings = (device: "deck" | "machine" | "frame"): Features => ({
  verified: `${device}-verified`,
  "playable,verified": `${device}-playable`,
});

// SteamOS has one passing verdict, which the shelves keep as `playable`.
const STEAMOS: Features = { playable: "steamos-compatible" };

const levelsKey = (levels: unknown) =>
  Array.isArray(levels) ? [...new Set(levels.map(String))].sort().join(",") : "";

function rated(sets: Features): Pair {
  return ({ levels }) => {
    const name = own(sets, levelsKey(levels));
    return name && feature(name);
  };
}

// Partial or full support is Steam's controller filter; full support alone is the store's
// category 28.
const CONTROLLER: Readonly<Record<string, SteamCollectionFilter>> = {
  "1": feature("controller"),
  "2": { categories: { all: [28] } },
};

// A store id as the store writes it: a shelf compares ids as text, so `028` is another one.
const ID = /^(0|[1-9]\d{0,8})$/;

function chosen(raw: unknown, mode: unknown): Choice<number> | undefined {
  const ids = Array.isArray(raw) ? [...new Set(raw.map(String))] : [];
  if (ids.length === 0 || !ids.every((id) => ID.test(id))) return undefined;
  const values = ids.map(Number);
  return mode === "all" || values.length === 1 ? { all: values } : { any: values };
}

const PAIRS: Readonly<Record<string, Pair>> = {
  deckCompatibility: rated(ratings("deck")),
  machineCompatibility: rated(ratings("machine")),
  frameCompatibility: rated(ratings("frame")),
  steamosCompatibility: rated(STEAMOS),
  controllerSupport: ({ min }) => own(CONTROLLER, min === undefined ? "1" : String(min)),
  storeCategory({ ids, mode }) {
    const categories = chosen(ids, mode);
    return categories && { categories };
  },
  // A tag kept by its name has no filter: Steam's takes the store's ids.
  storeTag({ tags, mode }) {
    const picked = chosen(tags, mode);
    return picked && { tags: picked };
  },
};

// A shelf from elsewhere may hold anything where a condition goes.
const isObject = (value: unknown) => typeof value === "object" && value !== null;

const treeList = (tree: Condition | undefined) =>
  tree && !isObject(tree) ? { match: "all", conditions: [tree] } : asList(tree);

function pairOf(c: Condition): SteamCollectionFilter | NoPair {
  if (!isObject(c)) return { why: "filter" };
  return isGroup(c) ? { why: "joined" } : filterPair(c);
}

function filterPair(c: Condition): SteamCollectionFilter | NoPair {
  if (!("filter" in c)) return { why: "filter" };
  const pair = c.negate ? undefined : own(PAIRS, c.filter)?.({ ...c.options });
  return pair ?? { why: "filter", type: c.filter };
}

const valuesOf = <T>(choice: Choice<T>): readonly T[] =>
  "all" in choice ? choice.all : choice.any;

// One value asks the same either way, so it goes with the others however they are joined.
const fits = <T>(choice: Choice<T>, either: boolean) =>
  valuesOf(choice).length === 1 || "any" in choice === either;

// The choices of one part of the filter as one: Steam takes all of the values or any of them,
// never a mix. False when they cannot be one; undefined when there is none.
function join<T>(choices: readonly Choice<T>[], either: boolean): Choice<T> | undefined | false {
  if (choices.length < 2) return choices[0];
  if (!choices.every((choice) => fits(choice, either))) return false;
  const values = [...new Set(choices.flatMap(valuesOf))];
  return either ? { any: values } : { all: values };
}

const partsOf = <K extends keyof SteamCollectionFilter>(
  pairs: readonly SteamCollectionFilter[],
  part: K,
) => pairs.flatMap((pair) => pair[part] ?? []);

const partCount = (pairs: readonly SteamCollectionFilter[]) =>
  new Set(pairs.flatMap((pair) => Object.keys(pair))).size;

// One part of the filter out of every condition that asks for it; nothing when none does.
function part<T>(
  choices: readonly Choice<T>[],
  either: boolean,
  as: (choice: Choice<T>) => SteamCollectionFilter,
): SteamCollectionFilter | undefined {
  const choice = join(choices, either);
  if (choice === false) return undefined;
  return choice ? as(choice) : {};
}

// Steam joins the parts of a filter with "and" alone, so conditions under "any" must share one.
function filterOf(
  pairs: readonly SteamCollectionFilter[],
  either: boolean,
): SteamCollectionFilter | undefined {
  if (either && partCount(pairs) > 1) return undefined;
  const features = part(partsOf(pairs, "features"), either, (choice) => ({ features: choice }));
  const tags = part(partsOf(pairs, "tags"), either, (choice) => ({ tags: choice }));
  const categories = part(partsOf(pairs, "categories"), either, (choice) => ({
    categories: choice,
  }));
  if (!features || !tags || !categories) return undefined;
  return { ...features, ...tags, ...categories };
}

function conditionsFilter(tree: Condition | undefined): SteamCollectionFilter | NoPair {
  const list = treeList(tree);
  if (list.conditions.length === 0) return { why: "unfiltered" };
  const pairs = list.conditions.map(pairOf);
  const without = pairs.find((pair): pair is NoPair => "why" in pair);
  if (without) return without;
  const filters = pairs.filter((pair): pair is SteamCollectionFilter => !("why" in pair));
  const either = list.match === "any" && filters.length > 1;
  return filterOf(filters, either) ?? { why: "joined" };
}

const hasGames = (value: unknown) => Array.isArray(value) && value.length > 0;

// What the shelf itself takes out of what its filters find, or adds to it.
function changedByHand(shelf: Doc, facts: ShelfFacts): NoPair | undefined {
  if (hasGames(shelf.hiddenAppIds)) return { why: "hidden" };
  if (facts.added) return { why: "added" };
  if (shelf.dedupeByExactName === true || facts.dedupeAll) return { why: "same-name" };
  return undefined;
}

function filterShelf(shelf: Doc, source: Doc, facts: ShelfFacts): Translation {
  const tree = (source.filter as Doc | undefined)?.condition as Condition | undefined;
  const filter = conditionsFilter(tree);
  if ("why" in filter) return { ok: false, ...filter };
  const changed = changedByHand(shelf, facts);
  return changed ? { ok: false, ...changed } : { ok: true, filter };
}

/** The shelf as a save writes it, as the filter of a dynamic collection or as what prevents it. */
export function translate(shelf: Doc, facts: ShelfFacts): Translation {
  if (facts.smart) return { ok: false, why: "smart" };
  const source = (shelf.source ?? {}) as Doc;
  if (source.type !== "filter") return { ok: false, why: "source" };
  return filterShelf(shelf, source, facts);
}

/** Whether two filters ask the same of Steam, whatever the order they list their values in. */
export function sameFilter(a: SteamCollectionFilter, b: SteamCollectionFilter): boolean {
  const text = (filter: SteamCollectionFilter) =>
    JSON.stringify(
      Object.entries(filter)
        .map(([part, choice]) => [part, "all" in choice, [...valuesOf<unknown>(choice)].sort()])
        .sort(),
    );
  return text(a) === text(b);
}
