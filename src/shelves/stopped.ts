// The shelves the core stopped resolving so they could not hold the client: one that resolved too
// often in a short time, and one whose snapshot would be too large to read at once. Each is
// logged once; refreshing the shelf brings it back.
import type { LogFields, Logger } from "../ports";

export type StopReason = "runs" | "size";

const MESSAGES: Readonly<Record<StopReason, string>> = {
  runs: "a shelf stopped following its changes: it resolved too often",
  size: "a shelf was not resolved: its snapshot would be too large",
};

export interface StoppedShelves {
  stop(shelfId: string, reason: StopReason, fields?: LogFields): void;
  resume(shelfId: string): void;
  has(shelfId: string): boolean;
  /** The stopped shelves' ids, in the order they stopped. */
  list(): readonly string[];
}

export function stoppedShelves(log?: Logger): StoppedShelves {
  const stopped = new Map<string, StopReason>();
  return {
    stop(shelfId, reason, fields) {
      if (stopped.has(shelfId)) return;
      stopped.set(shelfId, reason);
      log?.warn(MESSAGES[reason], { shelf: shelfId, ...fields });
    },
    resume: (shelfId) => void stopped.delete(shelfId),
    has: (shelfId) => stopped.has(shelfId),
    list: () => [...stopped.keys()],
  };
}
