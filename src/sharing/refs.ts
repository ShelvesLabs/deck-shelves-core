// What an item names outside itself: the collections it reads, and the plugins' sources, recipes,
// filter types and fields.

/** A source, recipe, filter type or field provider an item names. */
export interface Ref {
  readonly kind: "source" | "recipe" | "filter" | "field";
  readonly id: string;
}

type Doc = Record<string, unknown>;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

const OWN: readonly ((record: Doc) => Ref | undefined)[] = [
  (r) =>
    r.type === "external" && text(r.sourceId) ? { kind: "source", id: r.sourceId } : undefined,
  (r) => (r.type === "smart" && text(r.mode) ? { kind: "recipe", id: r.mode } : undefined),
  (r) => (text(r.filter) ? { kind: "filter", id: r.filter } : undefined),
  (r) => (text(r.field) ? { kind: "field", id: r.field.split(".")[0] ?? r.field } : undefined),
];

function collectionOf(record: Doc): string | undefined {
  if (record.type === "collection" && text(record.collectionId)) return record.collectionId;
  const options = isRecord(record.options) ? record.options : {};
  return record.filter === "collection" && text(options.collectionId)
    ? options.collectionId
    : undefined;
}

const childrenOf = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  return isRecord(value) ? Object.values(value) : [];
};

// Every record of a value, depth first.
function recordsIn(value: unknown, out: Doc[] = []): Doc[] {
  if (isRecord(value)) out.push(value);
  for (const v of childrenOf(value)) recordsIn(v, out);
  return out;
}

const SMART_KINDS = new Set(["smartShelves", "savedSmartFilters"]);

/** The plugins' sources, recipes, filter types and field providers an item names, once each. */
export function refsOf(kind: string, item: Doc): Ref[] {
  const found = recordsIn(item).flatMap((r) => OWN.flatMap((own) => own(r) ?? []));
  if (SMART_KINDS.has(kind) && text(item.mode)) found.push({ kind: "recipe", id: item.mode });
  const seen = new Map(found.map((ref) => [`${ref.kind}:${ref.id}`, ref]));
  return [...seen.values()];
}

/** The collection ids an item reads, once each. */
export const collectionsOf = (item: Doc): string[] => [
  ...new Set(recordsIn(item).flatMap((r) => collectionOf(r) ?? [])),
];

const swapped = (key: string, value: unknown, from: string, to: string): unknown =>
  key === "collectionId" && value === from ? to : withCollection(value, from, to);

/** Each reference to one collection, switched to another. */
export function withCollection(value: unknown, from: string, to: string): unknown {
  if (Array.isArray(value)) return value.map((v) => withCollection(v, from, to));
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swapped(k, v, from, to)]));
}
