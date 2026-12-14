// Safe Mode after starts that never finished drawing the Home. The first activation since the
// client started counts the boot before it: started when the place first asked for the area,
// complete once the area drew. Three incomplete boots among the last six keep the plugin off the
// Home until the user leaves Safe Mode, which mounts the area again in the same activation.
import type { Logger, StoragePort } from "../ports";

export const BOOTS_KEY = "boot-outcomes-v1";
const INCOMPLETE_LIMIT = 3;
const WINDOW = 6;

export type BootOutcome = "complete" | "incomplete";

interface BootRecord {
  readonly started: boolean;
  readonly completed: boolean;
  readonly boots: readonly BootOutcome[];
  readonly safeMode: boolean;
}

const EMPTY: BootRecord = { started: false, completed: false, boots: [], safeMode: false };

function readRecord(value: unknown): BootRecord {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const boots = Array.isArray(raw.boots)
    ? raw.boots
        .filter((b): b is BootOutcome => b === "complete" || b === "incomplete")
        .slice(-WINDOW)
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
  /** The last boots counted, oldest first. */
  marks(): readonly BootOutcome[];
  /** Whether the record holds anything: a boot counted or started, or Safe Mode. */
  held(): boolean;
  started(): void;
  completed(): void;
  /** Writes the record clear, and only then leaves Safe Mode from the boots; false when the
   *  storage refuses it, which keeps Safe Mode on. */
  leave(): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}

export interface BootsOptions {
  readonly storage?: StoragePort;
  /** The first activation since the client started; undefined when the place cannot tell. */
  readonly newSession?: boolean;
  /** The place asks for Safe Mode itself. */
  readonly placeAsks: boolean;
  readonly log?: Logger;
}

export function boots(o: BootsOptions): Boots {
  const listeners = new Set<() => void>();
  let record = EMPTY;
  const counting = o.storage !== undefined && o.newSession !== undefined;
  const keep = (next: BootRecord) => {
    const changed = next.safeMode !== record.safeMode;
    record = next;
    if (changed) for (const listener of [...listeners]) listener();
  };
  const write = (next: BootRecord) => {
    keep(next);
    void o.storage?.write(BOOTS_KEY, next).catch(() => {});
  };

  const tellSafeMode = (on: boolean, incomplete: number) =>
    on && o.log?.info("start: Safe Mode, after starts that did not finish", { incomplete });

  const ready = (async () => {
    if (!o.storage) return;
    const kept = readRecord(await o.storage.read(BOOTS_KEY).catch(() => undefined));
    record = kept;
    if (o.newSession !== true || kept.safeMode) return;
    const last: BootOutcome | undefined = kept.started
      ? kept.completed
        ? "complete"
        : "incomplete"
      : undefined;
    const list = last ? [...kept.boots, last].slice(-WINDOW) : kept.boots;
    const incomplete = list.filter((b) => b === "incomplete").length;
    const safeMode = incomplete >= INCOMPLETE_LIMIT;
    tellSafeMode(safeMode, incomplete);
    write({ started: false, completed: false, boots: list, safeMode });
  })();

  return {
    ready,
    safeMode: () => o.placeAsks || record.safeMode,
    fromBoots: () => record.safeMode,
    marks: () => record.boots,
    held: () => record.started || record.boots.length > 0 || record.safeMode,
    started() {
      if (counting && !record.started) write({ ...record, started: true });
    },
    completed() {
      if (counting && !record.completed) write({ ...record, started: true, completed: true });
    },
    async leave() {
      if (!o.storage) return false;
      try {
        await o.storage.write(BOOTS_KEY, EMPTY);
      } catch {
        return false;
      }
      keep(EMPTY);
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
