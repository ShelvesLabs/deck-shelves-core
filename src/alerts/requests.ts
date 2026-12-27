// What an alert asks: its target's request as the Home resolves it, every matching game up to 500
// and without the manual order, narrowed by the alert's own condition; and the signature that says
// when that request changed. The request is a canonical shelf, read from the document's.
import { isOnlineType } from "../editor/conditions";
import { isOnlineSource } from "../settings/sources";
import { canonical } from "../settings/stamp";
import {
  type CanonicalShelf,
  canonicalShelf,
  type StoredKind,
  shelfOf,
  storedEntry,
} from "../shelves/canonical";
import { filterShelf } from "../shelves/saved-filters";
import { TARGET_LISTS, type TargetKind } from "./targets";

type Doc = Record<string, unknown>;

export interface AlertTarget {
  readonly kind: TargetKind;
  readonly id: string;
}

export interface Alert extends Doc {
  readonly id: string;
  readonly name?: string;
  readonly enabled?: boolean;
  readonly target: AlertTarget;
  readonly condition?: Doc;
  readonly leaving?: boolean;
}

/** The request of one check: a canonical shelf, as the resolver takes one. */
export type AlertRequest = CanonicalShelf;

/** The most games a check reads. */
export const ALERT_LIMIT = 500;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const listOf = (doc: Doc | undefined, list: string): Doc[] =>
  Array.isArray(doc?.[list]) ? (doc[list] as unknown[]).filter(isRecord) : [];

/** The document's alerts. */
export const alertsOf = (doc: Doc | undefined): Alert[] =>
  listOf(doc, "alerts").filter((a): a is Alert => isRecord(a.target)) as Alert[];

/** The entity an alert follows; none when it is gone. */
export const targetOf = (doc: Doc | undefined, target: AlertTarget): Doc | undefined =>
  listOf(doc, TARGET_LISTS[target.kind]).find((e) => e.id === target.id);

/** A target's name as the panel lists it. */
export const targetName = (entity: Doc | undefined): string =>
  String(entity?.title ?? entity?.name ?? "").trim();

/** Two conditions as one: both when both are there. */
export function joined(first: unknown, second: unknown): Doc | undefined {
  const parts = [first, second].filter(isRecord);
  if (parts.length < 2) return parts[0];
  return { match: "all", conditions: parts };
}

// The alert's condition narrows the source as a child filter does; a filter source narrows its
// own condition.
function narrowed(source: Doc, condition: Doc | undefined): Doc {
  if (!condition) return source;
  if (source.type !== "filter")
    return { ...source, childFilter: joined(source.childFilter, condition) };
  const filter = isRecord(source.filter) ? source.filter : {};
  return { ...source, filter: { ...filter, condition: joined(filter.condition, condition) } };
}

// A check reads its target without the manual order, up to the alerts' own limit, an unlimited shelf
// too; the clock of the entity is no part of what it asks.
function checked(shelf: CanonicalShelf, source: Doc | undefined): AlertRequest {
  const { manualOrder: _, unlimited: _all, updatedAt: _clock, ...fields } = shelf.fields;
  return { ...shelf, source, fields: { ...fields, limit: ALERT_LIMIT } };
}

function shelfRequest(shelf: CanonicalShelf, condition: Doc | undefined): AlertRequest {
  const source = isRecord(shelf.source) ? narrowed(shelf.source, condition) : shelf.source;
  return checked(shelf, source);
}

function smartRequest(smart: CanonicalShelf, condition: Doc | undefined): AlertRequest {
  const narrowedTo = joined(smart.source?.condition, condition);
  const source = { ...smart.source, ...(narrowedTo ? { condition: narrowedTo } : {}) };
  return checked({ ...smart, id: String(smart.id) }, source);
}

const REQUESTS = { shelf: shelfRequest, smart: smartRequest } as const;

// The kind of stored shelf a shelf target follows.
const STORED: Readonly<Partial<Record<TargetKind, StoredKind>>> = {
  shelf: "shelf",
  smartShelf: "smart",
};

// A saved filter as the shelf the previews resolve; a saved smart filter as a smart shelf of its
// fields under the alert's id.
const FILTERS: Readonly<
  Partial<Record<TargetKind, (filter: Doc, alert: Alert) => CanonicalShelf>>
> = {
  savedFilter: (filter) => canonicalShelf(filterShelf(filter, ALERT_LIMIT), "shelf"),
  savedSmartFilter: (filter, alert) => canonicalShelf({ ...filter, id: alert.id }, "smart"),
};

// The shelf an alert checks: a shelf target's canonical shelf, by its id and the list that stores
// it, or the one its saved filter makes.
function checkedShelf(doc: Doc | undefined, alert: Alert): CanonicalShelf | undefined {
  const { kind, id } = alert.target;
  const stored = STORED[kind];
  if (stored) return shelfOf(doc ?? {}, id, stored);
  const filter = targetOf(doc, alert.target);
  return filter && FILTERS[kind]?.(filter, alert);
}

/** The request of an alert over its target; none while the target is missing. */
export function requestOf(doc: Doc | undefined, alert: Alert): AlertRequest | undefined {
  const shelf = checkedShelf(doc, alert);
  return shelf && REQUESTS[shelf.stored](shelf, alert.condition);
}

const childrenOf = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  return isRecord(value) ? Object.values(value) : [];
};

// Whether a value names an online source or an online filter type anywhere in it.
function readsOnline(value: unknown): boolean {
  if (isRecord(value) && (isOnlineSource(value) || isOnlineType(String(value.filter ?? ""))))
    return true;
  return childrenOf(value).some(readsOnline);
}

/** Whether a request reads the store: an online source or an online filter. */
export const needsOnline = (request: AlertRequest): boolean => readsOnline(request);

/** The text whose digest is the signature: the request as its list would store it and the alert's
 *  condition, canonical. A kept signature says the same of the same request. */
export const signatureText = (request: AlertRequest, alert: Alert): string =>
  canonical({
    request: storedEntry(request),
    smart: request.stored === "smart",
    condition: alert.condition ?? null,
  });

const SOURCE_CONDITIONS = ["childFilter", "postFilter"] as const;

// The conditions a source holds, a composite's children's included.
function sourceConditions(source: unknown, depth = 0): unknown[] {
  if (!isRecord(source) || depth > 8) return [];
  const own = SOURCE_CONDITIONS.map((key) => source[key]);
  const filter = isRecord(source.filter) ? source.filter.condition : undefined;
  const children = Array.isArray(source.sources) ? source.sources : [];
  return [...own, filter, ...children.flatMap((c) => sourceConditions(c, depth + 1))];
}

/** A shelf holding only the conditions a request tests, which say whose data a check waits for. */
export function conditionsShelf(request?: AlertRequest): CanonicalShelf {
  const smart = request?.stored === "smart";
  const own = smart ? [request.source?.condition] : sourceConditions(request?.source);
  const conditions = own.filter(isRecord);
  const condition = conditions.length > 1 ? { match: "all", conditions } : conditions[0];
  const source = { type: "filter", filter: condition ? { condition } : {} };
  return canonicalShelf({ id: "alert-conditions", source }, "shelf");
}
