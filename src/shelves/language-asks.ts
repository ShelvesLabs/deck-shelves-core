// The games a shelf's `gameLanguage` conditions decide for, those the conditions around them do
// not settle on their own: the ones a condition cannot answer for yet, whose lists the store is
// asked for, and the ones it answers for, whose kept lists may have aged. The games the shelf drew
// come first in each, then the others in its order.
import {
  type Clock,
  type Condition,
  type Definitions,
  evaluate,
  expandCondition,
  type ItemId,
  type Request,
  type Snapshot,
  type Source,
  sortIds,
} from "@santojon/resolver";

/** The filter type that reads the languages a game comes in. */
export const LANGUAGE_TYPE = "gameLanguage";
const MAX_DEPTH = 32;
// No field type offers the operator, so the condition is unknown for every game.
const UNANSWERED: Condition = { field: "game.languages", operator: "unanswered" };

export interface LanguagesRead {
  /** The games no kept list answers for. */
  readonly unknown: readonly ItemId[];
  /** The games answered, by the place's summary or by kept lists. */
  readonly answered: readonly ItemId[];
}

// A condition over the games it may hold on.
interface Filtered {
  readonly condition: Condition | undefined;
  readonly items: readonly ItemId[];
  readonly joined?: true;
}

interface Reading {
  readonly snapshot: Snapshot;
  readonly definitions: Definitions;
  readonly clock: Clock;
}

const isLanguage = (value: object) => (value as { filter?: unknown }).filter === LANGUAGE_TYPE;

// The condition's own language conditions, at any depth, and the condition with each of them
// unanswered.
function apart(value: unknown, leaves: Condition[], depth = 0): unknown {
  if (depth > MAX_DEPTH || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((part) => apart(part, leaves, depth + 1));
  if (isLanguage(value)) {
    leaves.push(value as Condition);
    return UNANSWERED;
  }
  const parts = Object.entries(value).map(([key, part]) => [key, apart(part, leaves, depth + 1)]);
  return Object.fromEntries(parts);
}

// The condition goes on the list, and the games it does not leave out come back, whatever its
// language conditions answer.
function through(filtered: Filtered, r: Reading, out: Filtered[]): readonly ItemId[] {
  out.push(filtered);
  if (!filtered.condition) return filtered.items;
  const rest = apart(filtered.condition, []) as Condition;
  const read = expandCondition(rest, r.definitions, r.clock, filtered.joined);
  return filtered.items.filter((item) => evaluate(read, item, r.snapshot, r.clock) !== false);
}

function compositeFilters(
  source: Extract<Source, { kind: "composite" }>,
  r: Reading,
  out: Filtered[],
): readonly ItemId[] {
  const given = source.children.flatMap((child) => filtersIn(child.source, r, out));
  const items = through({ condition: source.childFilter, items: [...new Set(given)] }, r, out);
  return through({ condition: source.joinedFilter, items, joined: true }, r, out);
}

// Every condition of a source with the games it may hold on; gives the games the source may give.
function filtersIn(source: Source, r: Reading, out: Filtered[]): readonly ItemId[] {
  if (source.kind === "composite") return compositeFilters(source, r, out);
  if (source.kind === "filter")
    return through({ condition: source.condition, items: r.snapshot.items }, r, out);
  const items = through({ condition: source.condition, items: source.items ?? [] }, r, out);
  return through({ condition: source.childFilter, items }, r, out);
}

interface Parts {
  readonly whole: Condition;
  /** The condition with each of its language conditions unanswered. */
  readonly without: Condition;
  readonly leaves: readonly Condition[];
}

// A condition as the resolver reads it, with its language conditions apart; none when it holds no
// language condition its type can read, which comes back from the resolver as it went.
function partsOf({ condition, joined }: Filtered, r: Reading): Parts | undefined {
  const stored: Condition[] = [];
  const rest = apart(condition, stored) as Condition | undefined;
  const expand = (c: Condition) => expandCondition(c, r.definitions, r.clock, joined);
  const leaves = stored.map(expand).filter((leaf, at) => leaf !== stored[at]);
  if (!condition || !rest || leaves.length === 0) return undefined;
  return { whole: expand(condition), without: expand(rest), leaves };
}

interface Decided {
  readonly unknown: Set<ItemId>;
  readonly answered: Set<ItemId>;
}

// What one condition's language conditions decide: nothing for a game the rest of it settles.
function readIn(filtered: Filtered, r: Reading, into: Decided) {
  const parts = partsOf(filtered, r);
  if (!parts) return;
  const open = (c: Condition, item: ItemId) => evaluate(c, item, r.snapshot, r.clock) === undefined;
  const undecided = (item: ItemId) =>
    open(parts.whole, item) && parts.leaves.some((leaf) => open(leaf, item));
  for (const item of filtered.items.filter((item) => open(parts.without, item)))
    (undecided(item) ? into.unknown : into.answered).add(item);
}

/** What a resolved request's language conditions read, the games it drew first. */
export function languagesRead(
  request: Request,
  snapshot: Snapshot,
  drawn: readonly ItemId[],
): LanguagesRead {
  const r: Reading = { snapshot, definitions: request.definitions ?? {}, clock: request.clock };
  const filters: Filtered[] = [];
  filtersIn(request.source, r, filters);
  const into: Decided = { unknown: new Set(), answered: new Set() };
  for (const filtered of filters) readIn(filtered, r, into);
  for (const item of into.unknown) into.answered.delete(item);
  const context = { ...r, seed: request.seed, viewId: request.viewId, orders: request.orders };
  const ordered = (items: Set<ItemId>) => {
    const first = drawn.filter((id) => items.delete(id));
    return items.size === 0 ? first : [...first, ...sortIds([...items], request.sort, context)];
  };
  return { unknown: ordered(into.unknown), answered: ordered(into.answered) };
}
