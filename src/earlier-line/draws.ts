// The random orders the Deck Shelves 3.4.x line drew, looked for once per shelf so an update keeps
// the order on show. That line named each order by its shelf and its set of apps.
import {
  type CompositeChild,
  type CompositeSource,
  type ItemId,
  type Request,
  resolve,
  type Snapshot,
  type Source,
} from "@santojon/resolver";
import type { EarlierRecordsPort } from "../ports";
import { type EarlierDraw, keptOrder } from "../shelves/draws";

/** The earlier line's name for a set of apps: a 32-bit hash of the sorted ids, in hex. */
export function earlierSetName(apps: readonly ItemId[]): string {
  let h = 5381;
  for (const id of [...apps].sort((a, b) => a - b)) h = ((h << 5) + h + (id & 0xffff)) & 0xffffffff;
  return (h >>> 0).toString(16);
}

function parsed(text: string | undefined): { ts?: unknown; order?: unknown } | undefined {
  try {
    const value: unknown = text === undefined ? undefined : JSON.parse(text);
    return typeof value === "object" && value !== null ? value : undefined;
  } catch {
    return undefined;
  }
}

// The order holds exactly the apps, as the earlier line checked before it reused one.
function sameApps(order: unknown, apps: readonly ItemId[]): order is ItemId[] {
  if (!Array.isArray(order) || order.length !== apps.length) return false;
  const held = new Set(order);
  return apps.every((id) => held.has(id));
}

/** The order the earlier line kept for the shelf and these apps, with when it was drawn. */
export async function earlierDraw(
  earlier: EarlierRecordsPort,
  shelfId: string,
  apps: readonly ItemId[],
): Promise<EarlierDraw | undefined> {
  const name = `ds-random-${shelfId}-${earlierSetName(apps)}`;
  const record = parsed(await earlier.read(name).catch(() => undefined));
  if (typeof record?.ts !== "number" || !sameApps(record.order, apps)) return undefined;
  return { at: record.ts, order: record.order };
}

// That line named a draw by the source's apps before its own shortcut dedupe, and a collection's
// with its hidden games. A tab's dedupe came first there, so it stays.
function asNamed(source: Source): Source {
  if (source.kind === "filter") return { ...source, policy: { ...source.policy, dedupe: "none" } };
  if (source.kind !== "provided" || source.family === "tab") return source;
  const hidden = source.family === "collection" ? { hidden: "keep" as const } : {};
  return { ...source, policy: { ...source.policy, dedupe: "none", ...hidden } };
}

// Every app the source gives, in the request's own terms otherwise.
const whole = (request: Request, snapshot: Snapshot, source = request.source): Request => ({
  ...request,
  source,
  limit: snapshot.items.length,
});

// The apps a source names its draw by: before the hidden list, the name dedupe and the limit.
function namedSet(request: Request, snapshot: Snapshot, source: Source): readonly ItemId[] {
  const all = whole(request, snapshot, asNamed(source));
  return resolve({ ...all, sort: undefined, hidden: undefined, dedupeByName: false }, snapshot).ids;
}

// A child that picks its own games leaves the joined apps to a draw of their own.
const picks = (source: CompositeSource) =>
  source.children.some((c) => c.sort !== undefined || Number(c.limit) >= 1);

const GIVEN = { order: "given" } as const;

// A child as it showed in its kept order, without its hidden games, the hidden list and its dedupes.
function keptChild(request: Request, snapshot: Snapshot, child: CompositeChild, draw: EarlierDraw) {
  const alone = keptOrder(whole(request, snapshot, child.source), draw.order);
  const items = resolve(alone, snapshot).ids;
  return { ...child, source: { kind: "provided", id: "kept", items, policy: GIVEN } as const };
}

// The children's kept orders joined as the composite joins them.
async function joinedDraw(
  earlier: EarlierRecordsPort,
  request: Request,
  snapshot: Snapshot,
  source: CompositeSource,
): Promise<EarlierDraw | undefined> {
  const named = source.children.map((c) => namedSet(request, snapshot, c.source));
  const draws = await Promise.all(named.map((apps) => earlierDraw(earlier, request.viewId, apps)));
  const kept = draws.filter((d) => d !== undefined);
  if (kept.length < draws.length) return undefined;
  const children = source.children.map((c, i) =>
    keptChild(request, snapshot, c, kept[i] as EarlierDraw),
  );
  const order = resolve(whole(request, snapshot, { ...source, children }), snapshot).ids;
  return { at: Math.min(...kept.map((d) => d.at)), order };
}

/**
 * The order the earlier line showed for a shelf of random order, while its draw holds. A composite
 * whose children follow its order drew each child apart and joined them; one with a child that
 * picks its own games drew the joined apps.
 */
export async function earlierOrder(
  earlier: EarlierRecordsPort,
  request: Request,
  snapshot: Snapshot,
): Promise<EarlierDraw | undefined> {
  const { source, viewId } = request;
  if (source.kind !== "composite")
    return earlierDraw(earlier, viewId, namedSet(request, snapshot, source));
  if (!picks(source)) return joinedDraw(earlier, request, snapshot, source);
  const joined = resolve({ ...whole(request, snapshot), sort: undefined }, snapshot).ids;
  return earlierDraw(earlier, viewId, joined);
}
