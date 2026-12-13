// What an alert asks: its target's request as the Home resolves it, every matching game up to 500
// and without the manual order, narrowed by the alert's own condition; and the signature that says
// when that request changed.
import { isOnlineType } from "../editor/conditions";
import { isOnlineSource } from "../settings/sources";
import { canonical } from "../settings/stamp";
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

/** The request of one check: a shelf or a smart shelf as the resolver takes them. */
export interface AlertRequest {
  readonly shelf: Doc;
  readonly smart: boolean;
}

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

function shelfRequest(shelf: Doc, condition: Doc | undefined): AlertRequest {
  const { manualOrder: _, updatedAt: _clock, ...rest } = shelf;
  const source = isRecord(shelf.source) ? narrowed(shelf.source, condition) : shelf.source;
  return { shelf: { ...rest, source, limit: ALERT_LIMIT }, smart: false };
}

function smartRequest(smart: Doc, id: string, condition: Doc | undefined): AlertRequest {
  const { manualOrder: _, updatedAt: _clock, ...rest } = smart;
  const narrowedTo = joined(smart.condition, condition);
  const shelf = {
    ...rest,
    id,
    limit: ALERT_LIMIT,
    ...(narrowedTo ? { condition: narrowedTo } : {}),
  };
  return { shelf, smart: true };
}

const REQUESTS: Readonly<Record<TargetKind, (entity: Doc, alert: Alert) => AlertRequest>> = {
  shelf: (entity, alert) => shelfRequest(entity, alert.condition),
  smartShelf: (entity, alert) => smartRequest(entity, String(entity.id), alert.condition),
  savedFilter: (entity, alert) => shelfRequest(filterShelf(entity, ALERT_LIMIT), alert.condition),
  savedSmartFilter: (entity, alert) => smartRequest(entity, alert.id, alert.condition),
};

/** The request of an alert over its target; none while the target is missing. */
export function requestOf(doc: Doc | undefined, alert: Alert): AlertRequest | undefined {
  const entity = targetOf(doc, alert.target);
  return entity && REQUESTS[alert.target.kind](entity, alert);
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
export const needsOnline = (request: AlertRequest): boolean => readsOnline(request.shelf);

/** The text whose digest is the signature: the request and the alert's condition, canonical. */
export const signatureText = (request: AlertRequest, alert: Alert): string =>
  canonical({ request: request.shelf, smart: request.smart, condition: alert.condition ?? null });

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
export function conditionsShelf(request: AlertRequest): Doc {
  const own = request.smart ? [request.shelf.condition] : sourceConditions(request.shelf.source);
  const conditions = own.filter(isRecord);
  const condition = conditions.length > 1 ? { match: "all", conditions } : conditions[0];
  return {
    id: "alert-conditions",
    source: { type: "filter", filter: condition ? { condition } : {} },
  };
}
