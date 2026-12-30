// Shelf sources. A known kind is rebuilt from its declared fields; a kind this model does not know,
// or a known one without the fields it needs, is kept as it is.
import { readParams } from "./source-params";
import { readReverse, readSortKeys } from "./sorting";
import { TABLE } from "./table";
import type { Trees } from "./trees";
import {
  cut,
  type Doc,
  dropped,
  hasOwn,
  type Issues,
  isFiniteNumber,
  isRecord,
  readAppIds,
  readFlag,
  readOneOf,
} from "./values";

const COMBINES = ["union", "intersection"];
const STORE_FLAGS = ["excludeOwned", "excludeOwnedNonSteam", "hideOwnedNonSteamCloud"];
// Deeper composites are kept as they are; the resolver bounds the depth it follows.
const MAX_DEPTH = 32;

interface Context {
  readonly at: string;
  readonly issues: Issues;
  readonly trees: Trees;
  readonly depth: number;
}

type KindRead = (raw: Doc, context: Context) => Doc | undefined;

const text = (value: unknown, min = 1): value is string =>
  typeof value === "string" && value.length >= min;

function withChildFilter(source: Doc, raw: Doc, { at, issues, trees }: Context): Doc {
  const childFilter = trees.tree(raw.childFilter, `${at}.childFilter`, issues);
  if (childFilter !== undefined) source.childFilter = childFilter;
  return source;
}

function readStoreKind(raw: Doc, context: Context): Doc {
  const source = withChildFilter({ type: raw.type }, raw, context);
  for (const name of STORE_FLAGS) {
    const flag = readFlag(raw[name], `${context.at}.${name}`, context.issues);
    if (flag !== undefined) source[name] = flag;
  }
  return source;
}

// A child's own pick inside a composite: its sort, the games it gives at most and, under a
// manual sort, the games placed first.
function readChild(value: unknown, context: Context): Doc[] {
  const source = readSource(value, context.at, context.issues, context.trees, context.depth);
  if (!source || source === value || !isRecord(value)) return source ? [source] : [];
  const { at, issues } = context;
  if (hasOwn(value, "sort")) {
    const sort = readSortKeys(value.sort, `${at}.sort`, issues);
    if (sort !== undefined) source.sort = sort;
  }
  if (hasOwn(value, "sortReverse")) {
    const reverse = readReverse(value.sortReverse, `${at}.sortReverse`, issues);
    if (reverse !== undefined) source.sortReverse = reverse;
  }
  if (isFiniteNumber(value.limit) && value.limit >= 1) source.limit = value.limit;
  else if (value.limit !== undefined && value.limit !== null)
    dropped(value.limit, `${at}.limit`, issues);
  if (hasOwn(value, "manualOrder")) {
    const placed = readAppIds(value.manualOrder, `${at}.manualOrder`, issues);
    if (placed !== undefined) source.manualOrder = placed;
  }
  return [source];
}

function readComposite(raw: Doc, context: Context): Doc | undefined {
  const { at, issues, depth } = context;
  const combine = readOneOf(raw.combine, COMBINES, `${at}.combine`, issues);
  if (combine === undefined || depth >= MAX_DEPTH) return undefined;
  const children = Array.isArray(raw.sources) ? raw.sources : [];
  const sources = children.flatMap((child, i) =>
    readChild(child, { ...context, at: `${at}.sources.${i}`, depth: depth + 1 }),
  );
  const source = withChildFilter({ type: "composite", combine, sources }, raw, context);
  const postFilter = context.trees.tree(raw.postFilter, `${at}.postFilter`, issues);
  if (postFilter !== undefined) source.postFilter = postFilter;
  return source;
}

function readExternal(raw: Doc, { at, issues }: Context): Doc | undefined {
  if (!text(raw.sourceId)) return undefined;
  const source: Doc = { type: "external", sourceId: raw.sourceId };
  const params = readParams(raw.params, `${at}.params`, issues);
  if (params !== undefined) source.params = params;
  return source;
}

const KINDS: Readonly<Record<string, KindRead>> = {
  collection: (raw, context) =>
    text(raw.collectionId, 0)
      ? withChildFilter({ type: "collection", collectionId: raw.collectionId }, raw, context)
      : undefined,
  tab: (raw, context) =>
    text(raw.tab) ? withChildFilter({ type: "tab", tab: raw.tab }, raw, context) : undefined,
  filter: (raw, { at, issues, trees }) => ({
    type: "filter",
    filter: trees.filter(raw.filter ?? {}, `${at}.filter`, issues),
  }),
  external: readExternal,
  builtin: (raw) => (text(raw.sourceId) ? { type: "builtin", sourceId: raw.sourceId } : undefined),
  smart: (raw) =>
    text(raw.mode) && cut(raw.mode, TABLE.limits.idLength) === raw.mode
      ? { type: "smart", mode: raw.mode }
      : undefined,
  wishlist: readStoreKind,
  store: readStoreKind,
  composite: readComposite,
};

// A shelf's source, or a composite's child at `depth`; unset when it is not an object.
export function readSource(
  value: unknown,
  at: string,
  issues: Issues,
  trees: Trees,
  depth = 0,
): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const kind = typeof value.type === "string" && hasOwn(KINDS, value.type) ? value.type : "";
  const source = kind ? KINDS[kind]?.(value, { at, issues, trees, depth }) : undefined;
  if (source) return source;
  issues.push(at);
  return value;
}

const isStore = (type: unknown): type is "wishlist" | "store" =>
  type === "wishlist" || type === "store";

type Store = "wishlist" | "store" | "mixed";

// Several sources are of one store when all of them are, and mixed when each is of some store.
function storeOfAll(stores: ReadonlySet<Store | undefined>): Store | undefined {
  if (stores.size === 1) return [...stores][0];
  return stores.size === 0 || stores.has(undefined) ? undefined : "mixed";
}

/** Where every game of a source comes from: the wishlist, the store or both; none for a source with
 *  any game of the library. */
export function storeOf(source: unknown): Store | undefined {
  const s = source as Record<string, unknown> | undefined;
  if (isStore(s?.type)) return s.type;
  if (s?.type !== "composite" || !Array.isArray(s.sources)) return undefined;
  return storeOfAll(new Set((s.sources as unknown[]).map(storeOf)));
}

/** A source of store or wishlist games, alone or inside a composite. */
export function isOnlineSource(source: unknown): boolean {
  const s = source as Record<string, unknown> | undefined;
  if (!s) return false;
  if (isStore(s.type)) return true;
  return (
    s.type === "composite" &&
    Array.isArray(s.sources) &&
    (s.sources as unknown[]).some(isOnlineSource)
  );
}
