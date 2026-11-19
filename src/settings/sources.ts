// Shelf sources. A known kind is rebuilt from its declared fields; a kind this model does not know,
// or a known one without the fields it needs, is kept as it is.
import { readReverse, readSortKeys } from "./sorting";
import { TABLE } from "./table";
import type { Trees } from "./trees";
import {
  cut,
  type Doc,
  dropped,
  hasOwn,
  type Issues,
  isRecord,
  readFlag,
  readOneOf,
} from "./values";

const COMBINES = ["union", "intersection"];
const ORDER_POLICIES = ["sources", "global", "interleave"];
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

function readEntryOrder(value: unknown, at: string, issues: Issues): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  if (value.mode === "inherit") return { mode: "inherit" };
  const reverse = readReverse(value.reverse, `${at}.reverse`, issues);
  if (value.mode === "native" && !Array.isArray(reverse)) {
    return reverse === undefined ? { mode: "native" } : { mode: "native", reverse };
  }
  if (value.mode !== "sort") return dropped(value, at, issues);
  const keys = readSortKeys(value.keys, `${at}.keys`, issues, ["manual", "random"]);
  if (keys === undefined) return dropped(value, at, issues);
  return reverse === undefined ? { mode: "sort", keys } : { mode: "sort", keys, reverse };
}

function readChild(value: unknown, context: Context): Doc[] {
  const source = readSource(value, context.at, context.issues, context.trees, context.depth);
  if (!source || source === value || !isRecord(value)) return source ? [source] : [];
  const { at, issues } = context;
  const entryOrder = readEntryOrder(value.entryOrder, `${at}.entryOrder`, issues);
  if (entryOrder) source.entryOrder = entryOrder;
  const limit = value.entryLimit;
  if (Number.isInteger(limit) && (limit as number) >= 1) source.entryLimit = limit;
  else dropped(limit, `${at}.entryLimit`, issues);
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
  const orderPolicy = readOneOf(raw.orderPolicy, ORDER_POLICIES, `${at}.orderPolicy`, issues);
  if (orderPolicy) source.orderPolicy = orderPolicy;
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
  external: (raw) =>
    text(raw.sourceId) ? { type: "external", sourceId: raw.sourceId } : undefined,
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
