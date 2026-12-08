// The random orders the Deck Shelves 3.4.x line drew, looked for once per shelf so an update keeps
// the order on show. That line named each order by its shelf and its set of apps.
import type { ItemId } from "@santojon/resolver";
import type { EarlierRecordsPort } from "../ports";
import type { EarlierDraw } from "../shelves/draws";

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
