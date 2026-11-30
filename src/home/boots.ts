// Safe Mode after starts that never finished drawing the Home. The first activation since the
// client started counts the boot before it: started when the place first asked for the area,
// complete once the area drew. Three incomplete boots among the last six keep the plugin off the
// Home until the user leaves Safe Mode.
import type { StoragePort } from "../ports";

export const BOOTS_KEY = "boot-outcomes-v1";
const INCOMPLETE_LIMIT = 3;
const WINDOW = 6;

type Outcome = "complete" | "incomplete";

interface BootRecord {
  readonly started: boolean;
  readonly completed: boolean;
  readonly boots: readonly Outcome[];
  readonly safeMode: boolean;
}

const EMPTY: BootRecord = { started: false, completed: false, boots: [], safeMode: false };

function readRecord(value: unknown): BootRecord {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const boots = Array.isArray(raw.boots)
    ? raw.boots.filter((b): b is Outcome => b === "complete" || b === "incomplete").slice(-WINDOW)
    : [];
  return {
    started: raw.started === true,
    completed: raw.completed === true,
    boots,
    safeMode: raw.safeMode === true,
  };
}

export interface Boots {
  /** Settles once the record is read and this start's boot counted. */
  readonly ready: Promise<void>;
  /** Whether Safe Mode is on, the place's or the boots'. */
  safeMode(): boolean;
  /** Whether the boots turned Safe Mode on, so the user can leave it. */
  fromBoots(): boolean;
  started(): void;
  completed(): void;
  /** Clears the record: the notice goes, and the Home comes back at the next start. */
  leave(): void;
  subscribe(listener: () => void): () => void;
}

export interface BootsOptions {
  readonly storage?: StoragePort;
  /** The first activation since the client started; undefined when the place cannot tell. */
  readonly newSession?: boolean;
  /** The place asks for Safe Mode itself. */
  readonly placeAsks: boolean;
}

export function boots(o: BootsOptions): Boots {
  const listeners = new Set<() => void>();
  let record = EMPTY;
  const counting = o.storage !== undefined && o.newSession !== undefined;
  const write = (next: BootRecord) => {
    const changed = next.safeMode !== record.safeMode;
    record = next;
    void o.storage?.write(BOOTS_KEY, next).catch(() => {});
    if (changed) for (const listener of [...listeners]) listener();
  };

  const ready = (async () => {
    if (!o.storage) return;
    const kept = readRecord(await o.storage.read(BOOTS_KEY).catch(() => undefined));
    record = kept;
    if (o.newSession !== true || kept.safeMode) return;
    const last: Outcome | undefined = kept.started
      ? kept.completed
        ? "complete"
        : "incomplete"
      : undefined;
    const list = last ? [...kept.boots, last].slice(-WINDOW) : kept.boots;
    const incomplete = list.filter((b) => b === "incomplete").length;
    write({
      started: false,
      completed: false,
      boots: list,
      safeMode: incomplete >= INCOMPLETE_LIMIT,
    });
  })();

  return {
    ready,
    safeMode: () => o.placeAsks || record.safeMode,
    fromBoots: () => record.safeMode,
    started() {
      if (counting && !record.started) write({ ...record, started: true });
    },
    completed() {
      if (counting && !record.completed) write({ ...record, started: true, completed: true });
    },
    leave() {
      if (o.storage) write(EMPTY);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
