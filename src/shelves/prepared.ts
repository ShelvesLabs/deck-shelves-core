// What an alias's optional members ask of a reading, done before the resolver reads, which knows
// only an option's default, table and factor. A stored option read trimmed, only as a number,
// without the members its table does not name or in the shape the type declares for it is read
// here and handed to the resolver under a name of its own; a type's answer for options it cannot
// read stands in for the condition; a sort key on a source of another kind orders by name.
import type {
  AliasChoice,
  AliasCondition,
  AliasGroup,
  AliasOption,
  AliasValue,
  FilterAlias,
  ShelfSourceParameter,
  SortAlias,
} from "@deck-shelves/api";
import {
  type Condition,
  type ConditionGroup,
  expandCondition,
  type FilterCondition,
  type Sort,
} from "@santojon/resolver";
import { NAME_SORT } from "../providers/definitions";
import { isRecord } from "../settings/values";
import { takenBy } from "./source-parameters";

type Readable = Pick<FilterAlias, "condition" | "joined" | "ifUnreadable" | "options">;

export interface Aliases {
  readonly filters?: Readonly<Record<string, Readable>>;
  readonly sorts?: Readonly<Record<string, Pick<SortAlias, "parts" | "sourceTypes">>>;
}

export interface Prepared<D extends Aliases> {
  /** The aliases as the resolver reads them. */
  readonly definitions: D;
  /** A stored condition with what its types' members ask; `joined` on a composite's joined set. */
  condition(c: Condition | undefined, joined?: boolean): Condition | undefined;
  /** The sort a source of that kind orders by. */
  sort(sort: Sort | undefined, source: string): Sort | undefined;
}

// An option read here, and the name the resolver finds its value under.
interface Handed {
  readonly name: string;
  readonly option: AliasOption;
  readonly shape: ShelfSourceParameter | undefined;
}

// What a filter type's alias needs of a stored condition: the options read here, the options
// that hold stored conditions, and the options the type declares, by name.
interface Plan {
  readonly handed: Handed[];
  readonly held: string[];
  readonly declared: ReadonlyMap<string, ShelfSourceParameter>;
}

// A stored value outside the shape its type declares for the option.
const OUTSIDE = Symbol("outside");
const PASSES: Condition = { match: "all", conditions: [] };
// Not an empty `any`: a request reads a stored group without conditions as passing.
const FAILS: Condition = { match: "any", conditions: [PASSES], negate: true };
const EPOCH = { now: 0, offsetMinutes: 0 };
const MAX_DEPTH = 32;
const BRANCHES = ["ifMissing", "ifEmpty", "otherwise"] as const;

const own = <T>(table: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(table, name) ? table[name] : undefined;
const missing = (v: unknown) => v === undefined || v === null;
const kindOf = (v: unknown) => (Array.isArray(v) ? "list" : typeof v);
const isOption = (v: unknown): v is AliasOption => isRecord(v) && typeof v.option === "string";
const isAgo = (v: unknown): v is { secondsAgo: AliasValue } => isRecord(v) && "secondsAgo" in v;
const refines = (o: AliasOption) =>
  o.trim === true || o.strictNumbers === true || o.dropUnmapped === true;

const readHere = (o: AliasOption, plan: Plan) => refines(o) || plan.declared.has(o.option);

// No stored option holds a NUL, so the name is the core's alone.
function handOver(o: AliasOption, plan: Plan): AliasOption {
  const name = `\u0000${plan.handed.length}`;
  plan.handed.push({ name, option: o, shape: plan.declared.get(o.option) });
  const map = o.map ? { map: o.map } : {};
  return o.times === undefined
    ? { option: name, ...map }
    : { option: name, ...map, times: o.times };
}

function valueIn(v: AliasValue | undefined, plan: Plan): AliasValue | undefined {
  if (isOption(v)) return readHere(v, plan) ? handOver(v, plan) : v;
  if (Array.isArray(v)) return v.map((x) => valueIn(x, plan)) as AliasValue;
  return isAgo(v) ? { secondsAgo: valueIn(v.secondsAgo, plan) as number | AliasOption } : v;
}

// A template for each member of a stored list reads the member, never the options.
function membersIn(members: AliasGroup["conditions"], plan: Plan): AliasGroup["conditions"] {
  if (!("option" in members)) return members.map((x) => conditionIn(x, plan));
  if (!("each" in members)) plan.held.push(members.option);
  return members;
}

function groupIn(g: AliasGroup, plan: Plan): AliasGroup {
  const out = { ...g, conditions: membersIn(g.conditions, plan) };
  if ("threshold" in out) out.threshold = valueIn(out.threshold, plan);
  if ("atLeast" in out) out.atLeast = valueIn(out.atLeast, plan);
  if ("atMost" in out) out.atMost = valueIn(out.atMost, plan);
  return out;
}

function choiceIn(c: AliasChoice, plan: Plan): AliasChoice {
  const out: AliasChoice = { ...c };
  if (c.cases)
    out.cases = Object.fromEntries(
      Object.entries(c.cases).map(([value, branch]) => [value, conditionIn(branch, plan)]),
    );
  for (const key of BRANCHES) {
    const branch = c[key];
    if (branch) out[key] = conditionIn(branch, plan);
  }
  return out;
}

function conditionIn(c: AliasCondition, plan: Plan): AliasCondition {
  if ("match" in c) return groupIn(c, plan);
  if (!("field" in c) && !("clock" in c)) return choiceIn(c, plan);
  return c.value === undefined ? c : ({ ...c, value: valueIn(c.value, plan) } as AliasCondition);
}

function trimmed(v: unknown, o: AliasOption): unknown {
  if (o.trim !== true) return v;
  const trim = (x: unknown) => (typeof x === "string" ? x.trim() : x);
  return Array.isArray(v) ? v.map(trim) : trim(v);
}

// A stored value of another kind than the default reads as the default; against a number, numeric
// text is a number unless only a stored number is.
function ofKind(stored: unknown, fallback: unknown, strict: boolean): unknown {
  if (kindOf(fallback) !== "number" || strict)
    return kindOf(stored) === kindOf(fallback) ? stored : fallback;
  const n = Number(stored);
  return Number.isFinite(n) ? n : fallback;
}

function withDefault(stored: unknown, o: AliasOption): unknown {
  if (missing(stored)) return o.default;
  return o.default === undefined ? stored : ofKind(stored, o.default, o.strictNumbers === true);
}

function mappedOnly(v: unknown, o: AliasOption): unknown {
  if (o.dropUnmapped !== true || !o.map || !Array.isArray(v)) return v;
  const map = o.map;
  const kept = v.filter((x) => Object.hasOwn(map, String(x)));
  return kept.length > 0 ? kept : undefined;
}

// A declared option reads as the editor shows it: its default while unset.
function inShape(stored: unknown, shape: ShelfSourceParameter | undefined): unknown {
  if (!shape) return stored;
  if (missing(stored)) return shape.default;
  return takenBy(shape, stored) ?? OUTSIDE;
}

// What the resolver is handed for the option: undefined, which it cannot read, when unreadable.
function optionRead(options: Readonly<Record<string, unknown>>, { option: o, shape }: Handed) {
  const stored = inShape(own(options, o.option), shape);
  if (stored === OUTSIDE) return undefined;
  const value = mappedOnly(withDefault(trimmed(stored, o), o), o);
  const counted = o.strictNumbers === true && o.times !== undefined && !o.map;
  return counted && typeof value !== "number" ? undefined : value;
}

function planned(definitions: Aliases) {
  const plans = new Map<string, Plan>();
  const filters: Record<string, Readable> = {};
  for (const [type, alias] of Object.entries(definitions.filters ?? {})) {
    const declared = new Map((alias.options ?? []).map((p) => [p.name, p]));
    const plan: Plan = { handed: [], held: [], declared };
    const condition = conditionIn(alias.condition, plan);
    plans.set(type, plan);
    filters[type] = plan.handed.length > 0 ? { ...alias, condition } : alias;
  }
  return { plans, filters };
}

function holdsMembers(plans: ReadonlyMap<string, Plan>, d: Aliases): boolean {
  const filters = Object.values(d.filters ?? {});
  const sorts = Object.values(d.sorts ?? {});
  return (
    [...plans.values()].some((p) => p.handed.length > 0 || p.declared.size > 0) ||
    filters.some((a) => typeof a.ifUnreadable === "boolean") ||
    sorts.some((s) => Array.isArray(s.sourceTypes))
  );
}

type Sorts = NonNullable<Aliases["sorts"]>;

const outsideOf = (sorts: Sorts, source: string) => (key: string) => {
  const kinds: readonly string[] | undefined = own(sorts, key)?.sourceTypes;
  return Array.isArray(kinds) && !kinds.includes(source);
};

function sortFor(sorts: Sorts, sort: Sort | undefined, source: string): Sort | undefined {
  if (!sort) return sort;
  const outside = outsideOf(sorts, source);
  const keys: readonly string[] = [sort.keys].flat();
  if (!keys.some(outside)) return sort;
  const swapped = keys.map((k) => (outside(k) ? NAME_SORT.keys : k));
  return { ...sort, keys: Array.isArray(sort.keys) ? swapped : String(swapped[0]) };
}

interface Ready {
  readonly plans: ReadonlyMap<string, Plan>;
  readonly filters: Readonly<Record<string, Readable>>;
  readonly definitions: Aliases;
}

// The stored options, each declared one that is unset at its default.
function withDeclared(options: Readonly<Record<string, unknown>>, plan: Plan) {
  const out: Record<string, unknown> = { ...options };
  for (const [name, shape] of plan.declared) if (missing(out[name])) out[name] = shape.default;
  return out;
}

const heldIn = (ready: Ready, held: unknown, joined: boolean, depth: number) =>
  Array.isArray(held) ? held.map((x) => within(ready, x, joined, depth + 1)) : held;

function optionsOf(ready: Ready, c: FilterCondition, plan: Plan, joined: boolean, depth: number) {
  const options: Readonly<Record<string, unknown>> = isRecord(c.options) ? c.options : {};
  const out = withDeclared(options, plan);
  for (const name of plan.held) out[name] = heldIn(ready, own(options, name), joined, depth);
  for (const handed of plan.handed) out[handed.name] = optionRead(options, handed);
  return out;
}

// The type's answer for options it cannot read, before the stored negation.
function answered(ready: Ready, c: FilterCondition, read: FilterCondition, joined: boolean) {
  const alias = own(ready.filters, c.filter);
  if (typeof alias?.ifUnreadable !== "boolean" || (joined && !alias.joined)) return read;
  if (expandCondition(read, ready.definitions, EPOCH, joined) !== read) return read;
  return alias.ifUnreadable !== Boolean(c.negate) ? PASSES : FAILS;
}

function filterIn(ready: Ready, c: FilterCondition, joined: boolean, depth: number): Condition {
  const plan = ready.plans.get(c.filter);
  if (!plan) return c;
  const options = plan.handed.length + plan.held.length + plan.declared.size > 0;
  return answered(
    ready,
    c,
    options ? { ...c, options: optionsOf(ready, c, plan, joined, depth) } : c,
    joined,
  );
}

const isGroup = (c: Condition): c is ConditionGroup => "match" in c && Array.isArray(c.conditions);

function within(ready: Ready, c: Condition, joined: boolean, depth: number): Condition {
  if (depth > MAX_DEPTH || typeof c !== "object" || c === null) return c;
  if ("filter" in c) return filterIn(ready, c, joined, depth);
  return isGroup(c)
    ? { ...c, conditions: c.conditions.map((x) => within(ready, x, joined, depth + 1)) }
    : c;
}

/** The aliases, and the stored conditions and sorts, as the resolver reads what their members
 *  ask; with no member in any alias, all as they are. */
export function prepared<D extends Aliases>(definitions: D): Prepared<D> {
  const { plans, filters } = planned(definitions);
  if (!holdsMembers(plans, definitions))
    return { definitions, condition: (c) => c, sort: (s) => s };
  const ready = { plans, filters, definitions: { ...definitions, filters } as D };
  const sorts = definitions.sorts ?? {};
  return {
    definitions: ready.definitions,
    condition: (c, joined = false) => c && within(ready, c, joined, 0),
    sort: (sort, source) => sortFor(sorts, sort, source),
  };
}
