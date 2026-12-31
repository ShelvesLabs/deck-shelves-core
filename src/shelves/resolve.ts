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
  type ConditionGroup,
  type Definitions,
  type Dependencies,
  dependencies,
  MAX_COMPOSITE_DEPTH,
  passing,
  type ProvidedSource,
  type Request,
  type Result,
  resolve,
  resolveGradually,
  type Schema,
  type Snapshot,
  type Sort,
  type Source,
  sortIds,
} from "@santojon/resolver";
import { earlierOrder } from "../earlier-line/draws";
import { OUTSIDE_FIELDS, type OnlineSource } from "../online/online";
import type { KeptIds } from "../online/records";
import {
  type EarlierRecordsPort,
  type EnvironmentPort,
  type LibraryList,
  type LibraryPort,
  NetworkError,
} from "../ports";
import { NAME_SORT } from "../providers/definitions";
import { clockOf } from "../providers/official";
import type { Registry } from "../registry/registry";
import { RETIRED_MODES } from "../settings/retired";
import { isUnlimited } from "../settings/shelves";
import { type AllDefinitions, definitionsOf } from "./aliases";
import { type CanonicalShelf, canonicalShelf, requestParts } from "./canonical";
import { schemaOf } from "./schema";
import type { AnswerKey, RecipeAnswers } from "./answers";
import { type DrawAsk, holdOf, keptOrder, type RandomDraws } from "./draws";
import { FOLLOWING_RECIPES, type HeldAnswer } from "./held-answers";
import { passEmptyGroups } from "./empty-groups";
import { clientTab, tabKey } from "./library-tabs";
import { type Prepared, prepared } from "./prepared";
import { valuesInUse } from "./source-parameters";
import { SOURCE_FAMILIES } from "./source-rules";
import type { Gather } from "./gather";
import { inClientLanguage } from "./client-language";
import { LANGUAGE_TYPE, type LanguagesRead, languagesRead } from "./language-asks";
import { fieldsIn, IN_LIBRARY, outsideFilter } from "./outside";
import type { StoppedShelves } from "./stopped";
import type { Stored } from "../settings/values";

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
  /** Asks, before the snapshot, for the data behind the fields a shelf reads: the apps its
   *  sources gave first, then the library's. */
  readonly prefetch?: (
    fields: ReadonlySet<string>,
    given: readonly ItemId[],
    library: readonly ItemId[],
  ) => Promise<void>;
  /** Asks, once the apps that pass are known and before they are sorted, for the data the sort's
   *  fields need; true when any came, so the snapshot is read again. */
  readonly beforeSort?: (
    fields: ReadonlySet<string>,
    passing: () => readonly ItemId[],
  ) => Promise<boolean>;
  /** Reads what an online source has kept, for a draft that asks the store nothing. */
  readonly keptOnline?: (kind: OnlineSource, params?: Stored) => Promise<KeptIds>;
  /** Hears, once a shelf with a condition on the games' languages resolved, how to learn the
   *  games it decides for; the shelf resolves without their lists. */
  readonly languages?: (read: () => LanguagesRead) => void;
  /** Where a shelf whose snapshot would be too large is stopped instead of gathered. */
  readonly stopped?: StoppedShelves;
  /** The shelves' kept draws; every random order takes the activation's seed without them. */
  readonly draws?: RandomDraws;
  /** Where a shelf with no draw yet looks for the order the earlier line drew for it. */
  readonly earlierRecords?: EarlierRecordsPort;
}

export interface ResolveOptions {
  /** Ends the resolution once aborted: the promise rejects with the signal's reason. */
  readonly signal?: AbortSignal;
  readonly focusedAppid?: number | null;
  /** The document's option that removes same-name duplicates on every shelf. */
  readonly globalDedupe?: boolean;
  /** A draft the editor previews, whose random draw is never kept. */
  readonly draft?: boolean;
  /** Asks the store nothing: the online sources give what their records hold, of any age. */
  readonly kept?: boolean;
  /** Hears the request and the snapshot the result is resolved from, before it is. */
  readonly inspect?: (request: Request, snapshot: Snapshot) => void;
}

export interface ShelfResult extends Result {
  /** Set when games may be missing: a source or a recipe gave as many as it was asked for, or an
   *  online source gave what an outdated record held, or had none. */
  readonly partial?: true;
  /** The recipes' answers and the draw the result rests on, when each of them is kept. */
  readonly held?: readonly HeldAnswer[];
}

// A resolution its caller aborted ends with nothing; any other error goes on.
export function unlessAborted(signal: AbortSignal | undefined) {
  return (error: unknown): undefined => {
    if (signal?.aborted) return undefined;
    throw error;
  };
}

export interface ShelfResolver {
  resolve(shelf: CanonicalShelf, options?: ResolveOptions): Promise<ShelfResult>;
  /** An entry of the document's `shelves`, or a draft of one. */
  resolveShelf(shelf: Stored, options?: ResolveOptions): Promise<ShelfResult>;
  /** An entry of the document's `smartShelves`, or a draft of one. */
  resolveSmartShelf(smart: Stored, options?: ResolveOptions): Promise<ShelfResult>;
}

const MAX_MODES = 5;
const MINUTE = 60_000;
// A snapshot is read in one go: past this many cells, reading it would hold the client for seconds.
const MAX_CELLS = 400_000;
// The fewest and the most games a source is asked for.
const LEAST_ASKED = 200;
const MOST_ASKED = 600;
// What an unlimited shelf asks each recipe for.
const RECIPE_ASKED = 500;
// The recipe that gives the library as it is, for the shelf's condition to choose from.
const WHOLE_LIBRARY = "custom";
const NOTHING_GATHERED: Snapshot = { items: [], fields: {}, cells: new Map() };

/** Same-name removal compares a game with no known name as `App <id>`, as the 3.x line did. */
export const UNNAMED_PREFIX = "App ";

type Answer = { items?: readonly ItemId[]; state?: "error" | "offline" };

// The stored kinds a source provider answers: the online ones by their kind, the others by id.
const ASKED = new Set(["builtin", "external", "wishlist", "store"]);
const ONLINE = new Set(["wishlist", "store"]);

// An online source's provider is told the owned games to leave out, as its parameters.
function askedOf(stored: Stored): { id: string; params?: Stored } {
  if (!ONLINE.has(String(stored.type))) return { id: String(stored.sourceId ?? "") };
  const { excludeOwned, excludeOwnedNonSteam, hideOwnedNonSteamCloud } = stored;
  return {
    id: String(stored.type),
    params: { excludeOwned, excludeOwnedNonSteam, hideOwnedNonSteamCloud },
  };
}

// What a plugin's source is told of the parameters it declares; nothing when it declares none.
const declaredValues = (
  { parameters }: ContextAwareShelfSourceDescriptor,
  stored: Stored,
): Stored | undefined => (parameters?.length ? valuesInUse(parameters, stored.params) : undefined);

function askPlain(d: ContextAwareShelfSourceDescriptor, stored: Stored, limit: number) {
  const given = declaredValues(d, stored);
  return given ? d.resolve(limit, given) : d.resolve(limit);
}

// Without the online feature an online source gives no app, as while it is off.
function onlineSource(
  stored: Stored,
  childFilter: Condition | undefined,
  pass: Building,
): ProvidedSource {
  const answer = pass.answer(stored) ?? { items: [] };
  const read = outsideFilter(childFilter, pass.prepared.definitions, OUTSIDE_FIELDS);
  return {
    kind: "provided",
    id: String(stored.type),
    family: "online",
    ...answer,
    childFilter: read,
  };
}

// What a group without conditions gives every app by its bounds: a weighted one passes with a
// threshold of 0 or less, a count one when 0 is within its bounds.
const EMPTY_BOUNDED = new Map<string, (c: ConditionGroup) => boolean>([
  ["weighted", (c) => (c.threshold ?? 1) <= 0],
  ["count", (c) => (c.atLeast ?? 0) <= 0 && (c.atMost ?? 0) >= 0],
]);

// A condition that may leave an app out. An `all` or `any` group without conditions passes every
// app, negated or not; a weighted or a count one passes them by its bounds.
function narrows(c: Condition | undefined): boolean {
  if (c === undefined) return false;
  if (!("match" in c) || !Array.isArray(c.conditions) || c.conditions.length > 0) return true;
  const passes = EMPTY_BOUNDED.get(c.match);
  return passes !== undefined && passes(c) === (c.negate === true);
}

/** A smart shelf's source: a condition that narrows keeps only the library's games of the
 *  recipes' answer, as only those have the fields it reads. */
function smartSource(stored: Stored, pass: Building): Source {
  const id = String(stored.mode ?? "");
  const answer = pass.answer(stored);
  if (!answer) return { kind: "provided", id, family: "smart" };
  const condition = filterOf(pass, stored.condition);
  const childFilter = filterOf(pass, stored.childFilter);
  const listed = new Set(pass.snapshot.items);
  const items =
    narrows(condition) && answer.items
      ? answer.items.filter((app) => listed.has(app))
      : answer.items;
  return { kind: "provided", id, family: "smart", ...answer, items, condition, childFilter };
}

const sortOf = (keys: unknown, reverse: unknown): Sort | undefined =>
  keys === undefined || keys === null
    ? undefined
    : { keys: keys as Sort["keys"], reverse: reverse as Sort["reverse"] };
const keysOf = (sort: Sort | undefined): string[] =>
  sort ? (Array.isArray(sort.keys) ? [...sort.keys] : [sort.keys as string]) : [];
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

const limitOf = (shelf: Stored): number => (finite(shelf.limit) ? shelf.limit : 20);
// The limit a shelf's request carries to cut by, its own or else 20; none on an unlimited shelf.
export const requestLimit = (shelf: Stored): number | undefined =>
  isUnlimited(shelf) ? undefined : limitOf(shelf);

/**
 * The sorts a stored shelf asks the Engine for: the shelf is manual when its sort or a filter's own
 * sort is; a manual shelf stands on its base with the base's reverse (by name unless set, and a
 * composite in its combined order), and a filter's own sort becomes that base. A filter orders by
 * its own sort, else by the shelf's.
 */
export function shelfOrder(shelf: Stored): { sort?: Sort; manualBase?: Sort; source: Stored } {
  const source = (shelf.source as Stored | undefined) ?? {};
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

/** Whether a shelf's order is random alone: a filter's own sort decides for it. */
export function randomAlone(sort: Sort | undefined, source: Stored): boolean {
  const own = source.type === "filter" ? sortOf(source.filter?.sort, false) : undefined;
  return keysOf(own ?? sort).join() === "random";
}

// What the resolver adds to a stored source of each kind: a client's own tab reads its rule, and
// an online source tells the games outside the library apart.
const ADDED_READS: Readonly<Record<string, (stored: Stored) => readonly string[]>> = {
  tab: (stored) => [...fieldsIn(clientTab(String(stored.tab ?? "")), new Set<string>())],
  wishlist: () => [IN_LIBRARY],
  store: () => [IN_LIBRARY],
};

const addedBy = (stored: Stored) => ADDED_READS[String(stored.type)]?.(stored) ?? [];

function addedReads(stored: Stored | undefined, out: Set<string>, depth = 0): void {
  if (!stored || depth > MAX_COMPOSITE_DEPTH) return;
  for (const field of addedBy(stored)) out.add(field);
  for (const child of stored.sources ?? []) addedReads(child, out, depth + 1);
}

/** The fields a shelf's snapshot gathers: what its request reads, the name the Engine orders by and
 *  what the resolver adds to the kinds of source it holds. */
export function gatheredFields(
  read: Dependencies,
  stored: Stored | undefined,
  byName: Iterable<string>,
): Set<string> {
  const out = new Set([...read.fields, ...byName]);
  addedReads(stored, out);
  return out;
}

// A collection by its id, or by that id URL-decoded.
function collectionOf(library: LibraryPort, raw: string): LibraryList | undefined {
  const id = raw.trim();
  let decoded = id;
  try {
    decoded = decodeURIComponent(id);
  } catch {}
  return library.collections().find((c) => c.id === id || c.id === decoded);
}

/** What a stored source becomes the Engine's with: the providers' answers and the library's lists,
 *  or none of them while only what it reads is asked. */
interface Building {
  readonly prepared: Prepared<AllDefinitions>;
  readonly snapshot: Snapshot;
  /** A provider's answer, by the stored source that asked it. */
  readonly answer: (stored: Stored) => Answer | undefined;
  readonly collection: (id: string) => readonly ItemId[];
  readonly tab: (tab: string, childFilter: Condition | undefined) => Source;
}

const filterOf = (pass: Building, c: unknown, joined = false) =>
  pass.prepared.condition(passEmptyGroups(c) as Condition | undefined, joined);
// The kind a sort alias names a stored source by: a list a source provider gives is external.
const kindOf = (stored: Stored | undefined) =>
  stored?.type === "builtin" ? "external" : String(stored?.type ?? "");
const missing = (id: string): ProvidedSource => ({ kind: "provided", id, family: "external" });

function providedSource(stored: Stored, pass: Building): Source {
  const answer = pass.answer(stored);
  const family = stored.type === "builtin" ? "list" : "external";
  const id = String(stored.sourceId ?? "");
  const childFilter = filterOf(pass, stored.childFilter);
  return { kind: "provided", id, family, ...answer, childFilter };
}

function compositeSource(stored: Stored, pass: Building, depth: number): Source {
  const children: CompositeChild[] = (stored.sources ?? []).map((child: Stored) => ({
    source: toSource(child, pass, depth + 1),
    sort: pass.prepared.sort(sortOf(child.sort, child.sortReverse), kindOf(child)),
    limit: child.limit,
    placed: child.manualOrder,
  }));
  return {
    kind: "composite",
    combine: stored.combine === "intersection" ? "intersection" : "union",
    children,
    childFilter: filterOf(pass, stored.childFilter),
    joinedFilter: filterOf(pass, stored.postFilter, true),
  };
}

const SOURCES: Readonly<Record<string, (stored: Stored, pass: Building, depth: number) => Source>> =
  {
    collection: (stored, pass) => {
      const id = String(stored.collectionId ?? "").trim();
      const items = pass.collection(id);
      return {
        kind: "provided",
        id,
        family: "collection",
        items,
        childFilter: filterOf(pass, stored.childFilter),
      };
    },
    tab: (stored, pass) =>
      pass.tab(String(stored.tab ?? "").trim(), filterOf(pass, stored.childFilter)),
    filter: (stored, pass) => ({
      kind: "filter",
      condition: filterOf(pass, stored.filter?.condition),
      sort: pass.prepared.sort(sortOf(stored.filter?.sort, stored.filter?.sortReverse), "filter"),
    }),
    builtin: providedSource,
    external: providedSource,
    smart: smartSource,
    wishlist: (stored, pass) => onlineSource(stored, filterOf(pass, stored.childFilter), pass),
    store: (stored, pass) => onlineSource(stored, filterOf(pass, stored.childFilter), pass),
    composite: compositeSource,
  };

/** The Engine's source for a stored one. */
function toSource(stored: Stored | undefined, pass: Building, depth = 0): Source {
  if (!stored || typeof stored !== "object" || depth > MAX_COMPOSITE_DEPTH)
    return missing("source");
  const type = String(stored.type ?? "");
  const build = Object.hasOwn(SOURCES, type) ? SOURCES[type] : undefined;
  return build ? build(stored, pass, depth) : missing(type);
}

// While only what a source reads is asked, every provider answers with nothing and every list is
// empty: a smart shelf keeps its condition, a tab its child filter.
const reading = (ready: Prepared<AllDefinitions>): Building => ({
  prepared: ready,
  snapshot: NOTHING_GATHERED,
  answer: () => ({}),
  collection: () => [],
  tab: (id, childFilter) => ({ kind: "provided", id, family: "tab", childFilter }),
});

const EPOCH = { now: 0, offsetMinutes: 0 };

// What a condition on the client's language reads is the same in any language.
const ANY_LANGUAGE = "en";

/** What a stored shelf, or a smart shelf with its source, reads: its request without the apps,
 *  read against the schema. The name order a source may fall back on is not counted. */
export function shelfDependencies(
  shelf: Stored,
  stored: Stored | undefined,
  definitions: AllDefinitions,
  schema: Schema,
  globalDedupe = false,
): Dependencies {
  const order = shelfOrder({ ...shelf, source: stored });
  const kind = kindOf(order.source);
  const read = (ready: Prepared<AllDefinitions>) => {
    const request: Request = {
      source: toSource(order.source, reading(ready)),
      limit: 1,
      sort: ready.sort(order.sort, kind),
      manualBase: ready.sort(order.manualBase, kind),
      dedupeByName: shelf.dedupeByExactName === true || globalDedupe,
      viewId: "",
      seed: 0,
      clock: EPOCH,
      definitions: ready.definitions,
      families: SOURCE_FAMILIES,
    };
    return dependencies(request, schema);
  };
  const ready = prepared(definitions);
  const found = read(ready);
  if (!found.filters.includes(LANGUAGE_TYPE)) return found;
  return read(inClientLanguage(ready, ANY_LANGUAGE));
}

/** The fields the sort keys read, through the sort definitions. */
function sortReads(keys: readonly string[], definitions: Definitions, schema: Schema): Set<string> {
  const request: Request = {
    source: { kind: "filter" },
    sort: { keys: [...keys] },
    limit: 1,
    viewId: "",
    seed: 0,
    clock: EPOCH,
    definitions,
  };
  return new Set(dependencies(request, schema).fields);
}

// A tab the place lists, by its id, name or path.
const placeTab = (tabs: readonly LibraryList[], tab: string) =>
  tabs.find((t) => t.id === tab) ??
  tabs.find((t) => t.name === tab) ??
  tabs.find((t) => t.path === tab);

const lastSegment = (tab: string) => tab.split("/").pop() ?? tab;

/** The sort keys a stored shelf and its source name, at any depth. */
export function sortKeysOf(shelf: Stored, source: Stored | undefined): string[] {
  const out = [
    ...keysOf(sortOf(shelf.sort, shelf.sortReverse)),
    ...keysOf(sortOf(shelf.manualBaseSort, false)),
  ];
  const walk = (s: Stored | undefined, depth = 0) => {
    if (!s || depth > MAX_COMPOSITE_DEPTH) return;
    out.push(...keysOf(sortOf(s.filter?.sort, false)), ...keysOf(sortOf(s.sort, false)));
    for (const child of s.sources ?? []) walk(child, depth + 1);
  };
  walk(source);
  return out;
}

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

// A failure holds no app and says so, so the Engine tells it from an empty answer.
const FAILED: Answer = { items: [], state: "error" };
const OFFLINE: Answer = { items: [], state: "offline" };

const offline = (error: unknown) =>
  error instanceof NetworkError && (error.reason === "offline" || error.reason === "timed-out");

const HOUR = 3_600_000;

// A result says where games may be missing, and the kept answers it rests on.
function withPass(result: Result, pass: { partial: boolean; held?: HeldAnswer[] }): ShelfResult {
  const held = pass.held?.length ? { held: pass.held } : {};
  return pass.partial ? { ...result, partial: true, ...held } : { ...result, ...held };
}

// The resolver reads a shelf a part at a time, and the screen draws between parts.
async function inParts<T>(
  parts: Generator<void, T, void>,
  timers: EnvironmentPort["timers"],
): Promise<T> {
  for (let next = parts.next(); ; next = parts.next()) {
    if (next.done) return next.value;
    await new Promise<void>((done) => timers.set(0, done));
  }
}

// Waits for a provider's answer, which may come at once, as a promise, or throw.
async function answerOf(call: () => unknown): Promise<Answer> {
  try {
    const ids = await call();
    if (!Array.isArray(ids)) return FAILED;
    return { items: ids.filter((id): id is ItemId => finite(id)) };
  } catch (error) {
    return offline(error) ? OFFLINE : FAILED;
  }
}

type Recipe = { d: SmartShelfSourceDescriptor; params?: Stored };

// How many apps each recipe is asked for: the shelf's limit, or room for a condition or a sort to
// choose from; the same number either way without a limit.
function askedOfRecipes(limit: number | undefined, wants: boolean): number {
  if (limit === undefined) return RECIPE_ASKED;
  return wants ? Math.max(limit * 4, LEAST_ASKED) : limit;
}

// What a smart shelf asks its recipes: the modes, how many apps, and how long an answer holds.
function recipeRequest(smart: Stored, limit: number | undefined) {
  const modes = [...new Set([smart.mode, ...(smart.compositeModes ?? [])])]
    .filter((m): m is string => typeof m === "string")
    .slice(0, MAX_MODES);
  const wants = smart.condition !== undefined || smart.sort !== undefined;
  const interval = finite(smart.refreshIntervalMinutes) ? smart.refreshIntervalMinutes : 60;
  return {
    modes,
    limit: askedOfRecipes(limit, wants),
    maxAge: interval * MINUTE,
    stored: (smart.smartParams ?? {}) as Stored,
  };
}

function paramsOf(recipe: Recipe, stored: Stored): Record<string, number> {
  const params: Record<string, number> = { ...(recipe.d.defaultParams ?? {}) };
  for (const [k, v] of Object.entries({ ...recipe.params, ...stored }))
    if (finite(v)) params[k] = v;
  return params;
}

// The recipes of composite modes: one that fails leaves the others, and all failing is a failure.
function combined(smart: Stored, answers: readonly Answer[]): Answer {
  const good = answers.filter((a) => !a.state).map((a) => a.items ?? []);
  if (good.length === 0) return FAILED;
  if (good.length < answers.length || smart.compositeCombine !== "intersection")
    return { items: interleave(good) };
  const [first = []] = good;
  return { items: first.filter((id) => good.every((g) => g.includes(id))) };
}

// An order provider's answer; undefined when it throws, the shelf aborts or `ms` passes first.
async function orderOf(
  descriptor: OrderProviderDescriptor,
  apps: ItemId[],
  timers: EnvironmentPort["timers"],
  ms: number,
  signal?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop);
  let cancelTimer = () => {};
  const timedOut = new Promise<undefined>((resolve) => {
    cancelTimer = timers.set(ms, () => {
      controller.abort();
      resolve(undefined);
    });
  });
  try {
    const order = await Promise.race([
      Promise.resolve(descriptor.order(apps, controller.signal)),
      timedOut,
    ]);
    return controller.signal.aborted ? undefined : order;
  } catch {
    return undefined;
  } finally {
    cancelTimer();
    signal?.removeEventListener("abort", stop);
  }
}

export function shelfResolver(options: ShelfResolverOptions): ShelfResolver {
  const { registry, library, environment } = options;
  const orderTimeout = options.orderTimeout ?? 10_000;

  interface Pass {
    readonly shelfId: string;
    readonly signal?: AbortSignal;
    readonly focusedAppid: number | null;
    /** How many games each source is asked for. */
    readonly fetch: number;
    /** Where the result is cut; an unlimited shelf's is not. */
    readonly limit?: number;
    /** Each provider's answer, by the stored source object that asked it. */
    readonly answers: Map<object, Answer>;
    readonly asking: Promise<void>[];
    /** Whether the online sources give only what they have kept. */
    readonly kept: boolean;
    readonly draft: boolean;
    /** What asks the store for the data the shelf reads. */
    readonly store: Pick<ShelfResolverOptions, "prefetch" | "beforeSort">;
    partial: boolean;
    /** The kept answers the result rests on; none once it rests on one that is not kept. */
    held?: HeldAnswer[];
  }

  const fetchOf = (limit: number | undefined) =>
    limit === undefined ? MOST_ASKED : Math.min(Math.max(limit * 4, LEAST_ASKED), MOST_ASKED);

  function passOf(shelf: Stored, o: ResolveOptions): Pass {
    const limit = requestLimit(shelf);
    const kept = o.kept === true;
    return {
      shelfId: String(shelf.id ?? ""),
      signal: o.signal,
      focusedAppid: o.focusedAppid ?? null,
      fetch: fetchOf(limit),
      limit,
      answers: new Map(),
      asking: [],
      kept,
      draft: o.draft === true,
      store: kept ? {} : options,
      partial: false,
      held: [],
    };
  }

  // An online source gives every id it has, whatever it is asked for.
  const boundOf = (id: string, asked: number) =>
    ONLINE.has(id) ? Number.POSITIVE_INFINITY : asked;

  // An answer of the size asked for may be cut there; a longer one was not cut.
  function noteBound(pass: Pass, asked: number, answer: Answer) {
    if (answer.items?.length === asked) pass.partial = true;
  }

  async function keptAnswer(kind: string, params: Stored | undefined, pass: Pass) {
    const found = await options.keptOnline?.(kind as OnlineSource, params);
    if (found?.outdated) pass.partial = true;
    return { items: found?.ids ?? [] };
  }

  // A draft's answer the store did not give came from what is kept, if anything is.
  async function noteKept(kind: string, pass: Pass, answer: Promise<Answer>) {
    const given = await answer;
    const kept = await options.keptOnline?.(kind as OnlineSource);
    if (kept?.outdated) pass.partial = true;
    return given;
  }

  // An online source, whose kept games stand in for the store's in a pass that asks nothing.
  function askOnline(
    kind: string,
    params: Stored | undefined,
    pass: Pass,
    ask: () => Promise<Answer>,
  ) {
    if (pass.kept) return keptAnswer(kind, params, pass);
    return pass.draft ? noteKept(kind, pass, ask()) : ask();
  }

  function askSource(stored: Stored, pass: Pass) {
    const { id, params } = askedOf(stored);
    const entry = registry.find<ContextAwareShelfSourceDescriptor>("source", id);
    if (!entry) return;
    const d = entry.descriptor;
    const context = { focusedAppid: pass.focusedAppid, shelfId: pass.shelfId };
    const ask = () =>
      answerOf(() =>
        entry.kind === "contextSource"
          ? d.resolve(pass.fetch, params ?? declaredValues(d, stored), context, pass.signal)
          : askPlain(d, stored, pass.fetch),
      );
    const answering: Promise<Answer> = ONLINE.has(id) ? askOnline(id, params, pass, ask) : ask();
    pass.asking.push(
      answering.then((answer) => {
        // An answer that settles after its provider left counts as none: no apps and no state,
        // which the Engine reads as a source nothing holds.
        const current = registry.find("source", id) === entry;
        pass.answers.set(stored, current ? answer : {});
        noteBound(pass, boundOf(id, pass.fetch), answer);
      }),
    );
  }

  function recipeFor(mode: string): { d: SmartShelfSourceDescriptor; params?: Stored } | undefined {
    const entry = registry.find<SmartShelfSourceDescriptor>("smartSource", mode);
    if (entry) return { d: entry.descriptor };
    const retired = RETIRED_MODES[mode];
    const replaced =
      retired && registry.find<SmartShelfSourceDescriptor>("smartSource", retired.mode);
    return replaced ? { d: replaced.descriptor, params: retired.params } : undefined;
  }

  interface RecipeAsk {
    readonly recipe: Recipe;
    readonly key: AnswerKey;
    readonly maxAge: number;
    readonly context: object;
    readonly pass: Pass;
  }

  async function reused(kept: RecipeAnswers | undefined, ask: RecipeAsk) {
    await kept?.ready;
    return kept?.reuse(ask.key, ask.maxAge);
  }

  // An answer asked for another account or for a request given up is not kept, nor a failure.
  function keep(kept: RecipeAnswers | undefined, ask: RecipeAsk, answer: Answer) {
    const current = !ask.pass.signal?.aborted && (options.account?.() ?? "") === ask.key.account;
    if (current && answer.items && !answer.state) kept?.keep(ask.key, answer.items);
  }

  async function askRecipe(ask: RecipeAsk): Promise<Answer> {
    const { recipe, key } = ask;
    const kept = FOLLOWING_RECIPES.has(recipe.d.id) ? undefined : options.answers;
    const again = await reused(kept, ask);
    if (again) return { items: [...again] };
    const resolveWith = recipe.d.resolve as (
      limit: number,
      params: Record<string, number>,
      context: object,
    ) => unknown;
    const answer = await answerOf(() =>
      resolveWith.call(recipe.d, key.limit, key.params, ask.context),
    );
    keep(kept, ask, answer);
    return answer;
  }

  // The answer a recipe gave, when it is the one kept for its key. One that follows its data holds
  // for as long as the data does, which the live shelves follow.
  function noteHeld(ask: RecipeAsk) {
    if (FOLLOWING_RECIPES.has(ask.recipe.d.id)) return;
    const at = options.answers?.keptAt(ask.key);
    if (at === undefined) ask.pass.held = undefined;
    else ask.pass.held?.push({ kind: "answer", key: ask.key, at, until: at + ask.maxAge });
  }

  // An unlimited shelf asks for the library past its end, so the answer never looks cut.
  const recipeLimit = (mode: string, limit: number, pass: Pass) =>
    mode === WHOLE_LIBRARY && pass.limit === undefined ? library.apps().length + 1 : limit;

  function askSmart(smart: Stored, pass: Pass) {
    const { modes, limit, maxAge, stored } = recipeRequest(smart, pass.limit);
    const recipes = modes.map(recipeFor);
    if (recipes.some((r) => !r)) return;
    const account = options.account?.() ?? "";
    const asked = recipes.map((r, i) => {
      const recipe = r as Recipe;
      const shelfId = modes.length > 1 ? `${pass.shelfId}:${modes[i]}` : pass.shelfId;
      const key = {
        account,
        shelfId,
        mode: modes[i] as string,
        limit: recipeLimit(modes[i] as string, limit, pass),
        params: paramsOf(recipe, stored),
      };
      const context = { focusedAppid: pass.focusedAppid, shelfId };
      const ask = { recipe, key, maxAge, context, pass };
      return askRecipe(ask).then((answer) => {
        noteBound(pass, key.limit, answer);
        noteHeld(ask);
        return answer;
      });
    });
    pass.asking.push(
      Promise.all(asked).then((answers) => {
        pass.answers.set(smart, combined(smart, answers));
      }),
    );
  }

  // The first pass asks every provider the stored source names.
  const asking: Record<string, (stored: Stored, pass: Pass, depth: number) => void> = {
    smart: (stored, pass) => askSmart(stored, pass),
    composite: (stored, pass, depth) => {
      for (const child of stored.sources ?? []) ask(child, pass, depth + 1);
    },
  };

  function ask(stored: Stored | undefined, pass: Pass, depth = 0) {
    if (!stored || typeof stored !== "object" || depth > MAX_COMPOSITE_DEPTH) return;
    const type = String(stored.type);
    (ASKED.has(type) ? askSource : asking[type])?.(stored, pass, depth);
  }

  // A tab the place does not list: one of the client's own, else a collection named by the tab or
  // its last path segment, as the earlier line listed collections among the tabs.
  function unlistedTab(tab: string, snapshot: Snapshot, definitions: Definitions) {
    const byName = (apps: readonly ItemId[]) => {
      const clock = clockOf(environment);
      return sortIds(apps, NAME_SORT, { snapshot, definitions, seed: 0, viewId: "", clock });
    };
    const rule = clientTab(tab);
    if (rule !== undefined) {
      const condition = rule ?? undefined;
      const passed = passing(condition, snapshot.items, snapshot, clockOf(environment));
      return { items: byName(passed), keepsHidden: tabKey(tab) === "hidden" };
    }
    const found = collectionOf(library, tab) ?? collectionOf(library, lastSegment(tab));
    const held = new Set(found?.appIds ?? []);
    return { items: byName(snapshot.items.filter((id) => held.has(id))) };
  }

  // The second pass builds the Engine's source from the answers and the snapshot.
  function building(pass: Pass, snapshot: Snapshot, ready: Prepared<AllDefinitions>): Building {
    const { definitions } = ready;
    return {
      prepared: ready,
      snapshot,
      answer: (stored) => pass.answers.get(stored),
      collection: (id) => collectionOf(library, id)?.appIds ?? [],
      tab(tab, childFilter) {
        const own = placeTab(library.tabs(), tab);
        const listed = own ? { items: own.appIds } : unlistedTab(tab, snapshot, definitions);
        return { kind: "provided", id: tab, family: "tab", childFilter, ...listed };
      },
    };
  }

  // The order of the key's provider; none when it is gone or its answer is not a list.
  async function orderBy(key: string, apps: ItemId[], signal?: AbortSignal) {
    const entry = registry.find<OrderProviderDescriptor>("orderProvider", key);
    if (!entry) return undefined;
    const order = await orderOf(entry.descriptor, apps, environment.timers, orderTimeout, signal);
    const current = registry.find("orderProvider", key) === entry;
    return Array.isArray(order) && current ? order.filter(finite) : undefined;
  }

  // The orders of the sort keys that name an order provider, asked before the Engine sorts.
  async function ordersFor(keys: readonly string[], apps: ItemId[], signal?: AbortSignal) {
    const orders: Record<string, ItemId[]> = {};
    await Promise.all(
      keys.map(async (key) => {
        const order = await orderBy(key, apps, signal);
        if (order) orders[key] = order;
      }),
    );
    return orders;
  }

  // The snapshot the sort reads: read again when the data its fields need came for the apps that
  // pass, taken in the library's order.
  async function sortReady(
    beforeSort: ShelfResolverOptions["beforeSort"],
    request: Request,
    gathered: Snapshot,
    fields: ReadonlySet<string>,
    candidates: readonly ItemId[],
    signal: AbortSignal | undefined,
    gathering: ReadonlySet<string>,
  ): Promise<Snapshot> {
    if (!beforeSort) return gathered;
    const passing = () => {
      const all = { ...request, sort: undefined, limit: candidates.length };
      const ids = new Set(resolve(all, gathered).ids);
      return candidates.filter((id) => ids.has(id));
    };
    const came = await beforeSort(fields, passing);
    return came ? (await options.gather(candidates, signal, gathering)).snapshot : gathered;
  }

  // An uncut result holds at most every candidate.
  const cutAt = (pass: Pass, candidates: readonly ItemId[]) => pass.limit ?? candidates.length;

  // The shelf fails as a source that failed, and is stopped until its refresh.
  function tooLarge(shelfId: string, limit: number, cells: number): Result {
    options.stopped?.stop(shelfId, "size", { cells, most: MAX_CELLS });
    const source: ProvidedSource = { kind: "provided", id: shelfId, family: "external", ...FAILED };
    const clock = clockOf(environment);
    const request = { source, limit, viewId: shelfId, seed: 0, clock, families: SOURCE_FAMILIES };
    return resolve(request, NOTHING_GATHERED);
  }

  async function earlierOf(request: Request, snapshot: Snapshot) {
    const { earlierRecords } = options;
    return earlierRecords ? earlierOrder(earlierRecords, request, snapshot) : undefined;
  }

  // What a shelf's draw is asked with: the earlier line's order is looked for only under a random
  // order alone, and never for a draft.
  function drawAsk(
    shelf: Stored,
    request: Request,
    snapshot: Snapshot,
    alone: boolean,
    draft: boolean,
  ): DrawAsk {
    const earlier = alone && !draft ? () => earlierOf(request, snapshot) : undefined;
    return { shelfId: request.viewId, holdHours: holdOf(shelf.randomHoldHours), draft, earlier };
  }

  // A shelf's random orders take its kept draw; with a hold of 0, the activation's seed. A shelf
  // with no random order draws nothing.
  async function drawn(request: Request, asked: DrawAsk, keys: string[], pass: Pass) {
    if (!options.draws || asked.holdHours === 0 || !keys.includes("random")) return request;
    const draw = await options.draws.current(asked);
    const until = draw.at + asked.holdHours * HOUR;
    pass.held?.push({ kind: "draw", shelfId: asked.shelfId, at: draw.at, until });
    const seeded = { ...request, seed: draw.seed };
    return draw.order ? keptOrder(seeded, draw.order) : seeded;
  }

  // Only a shelf with a condition on the games' languages reads the client's.
  const clientLanguage = (reads: Dependencies) =>
    reads.filters.includes(LANGUAGE_TYPE) ? environment.clientLanguage?.current() : undefined;

  // A shelf with no condition on the games' languages says nothing, so their lists are not asked.
  function askLanguages(reads: Dependencies, request: Request, snapshot: Snapshot, result: Result) {
    if (!reads.filters.includes(LANGUAGE_TYPE)) return;
    options.languages?.(() => languagesRead(request, snapshot, result.ids));
  }

  async function run(
    shelf: Stored,
    stored: Stored | undefined,
    o: ResolveOptions = {},
  ): Promise<ShelfResult> {
    const order = shelfOrder({ ...shelf, source: stored });
    const { source } = order;
    const pass = passOf(shelf, o);
    const dedupe = o.globalDedupe === true;
    ask(source, pass);
    await Promise.all(pass.asking);
    const libraryApps = library.apps().map((a) => a.appId);
    const provided = [...pass.answers.values()].flatMap((a) => a.items ?? []);
    const candidates = [...new Set([...libraryApps, ...provided])];
    const definitions = definitionsOf(registry);
    const schema = schemaOf(registry);
    const reads = shelfDependencies(shelf, source, definitions, schema, dedupe);
    const fields = gatheredFields(reads, source, sortReads([NAME_SORT.keys], definitions, schema));
    const limit = cutAt(pass, candidates);
    const cells = candidates.length * fields.size;
    if (cells > MAX_CELLS) return tooLarge(pass.shelfId, limit, cells);
    await pass.store.prefetch?.(new Set(reads.fields), provided, libraryApps);
    const { snapshot } = await options.gather(candidates, o.signal, fields);
    const ready = inClientLanguage(prepared(definitions), clientLanguage(reads));
    const engineSource = toSource(source, building(pass, snapshot, ready));
    const orders = await ordersFor(reads.orders, candidates, o.signal);
    const request: Request = {
      source: engineSource,
      limit,
      sort: ready.sort(order.sort, kindOf(source)),
      manualOrder: shelf.manualOrder,
      manualBase: ready.sort(order.manualBase, kindOf(source)),
      hidden: shelf.hiddenAppIds,
      dedupeByName: shelf.dedupeByExactName === true || dedupe,
      unnamedPrefix: UNNAMED_PREFIX,
      viewId: pass.shelfId,
      seed: options.seed(),
      clock: clockOf(environment),
      orders,
      definitions: ready.definitions,
      families: SOURCE_FAMILIES,
      nameSort: NAME_SORT,
    };
    const keys = sortKeysOf(shelf, source);
    const sortFields = sortReads(keys, definitions, schema);
    const { beforeSort } = pass.store;
    const sorted = await sortReady(
      beforeSort,
      request,
      snapshot,
      sortFields,
      candidates,
      o.signal,
      fields,
    );
    const alone = randomAlone(order.sort, source);
    const asked = drawAsk(shelf, request, sorted, alone, o.draft === true);
    const final = await drawn(request, asked, keys, pass);
    o.inspect?.(final, sorted);
    const parts = resolveGradually(final, sorted, { signal: o.signal });
    const result = await inParts(parts, environment.timers);
    askLanguages(reads, request, sorted, result);
    return withPass(result, pass);
  }

  const resolveCanonical: ShelfResolver["resolve"] = (canonical, o) => {
    const { shelf, source } = requestParts(canonical);
    return run(shelf, source, o);
  };
  return {
    resolve: resolveCanonical,
    resolveShelf: (shelf, o) => resolveCanonical(canonicalShelf(shelf, "shelf"), o),
    resolveSmartShelf: (smart, o) => resolveCanonical(canonicalShelf(smart, "smart"), o),
  };
}
