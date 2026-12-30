// What the Home shows of the rules: the shelves and smart shelves whose visibility holds, judged
// with each new document, each change of the device's readings and at the next hour any of them
// can change; each shelf's pin and collapse rules, judged when asked; and the Home's order over
// them.
import { localClock } from "../local-time";
import type { EnvironmentPort } from "../ports";
import type { DocumentSource } from "../public-api/reads";
import type { Stored } from "../settings/values";
import { type CanonicalShelf, canonicalShelves, type StoredKind } from "../shelves/canonical";
import { judgedEntry, type Visibility } from "./visibility";

type Doc = Record<string, unknown>;
/** A shelf or smart shelf as stored, with its pin and collapse rules. */
type Ruled = { readonly autoPin?: unknown; readonly autoCollapse?: unknown };

const SHORTEST_WAIT_MS = 1_000;

/** The id of a Surprise Me row starts with it, then names its recipe. */
export const SURPRISE_PREFIX = "surprise_";

/** The recipes Surprise Me draws from. */
export const SURPRISE_MODES: readonly string[] = [
  "daily_pick",
  "deck_picks",
  "on_deck",
  "recently_played",
  "long_session",
  "random_pick",
  "not_started",
  "best_unplayed",
  "quick_play",
  "interrupted",
  "non_steam",
  "spare_time",
  "time_of_day",
  "rediscover",
  "forgotten",
];

/** One row of the Home: a shelf, a smart shelf, or one of Surprise Me's recipes (`surprise_<mode>`). */
export interface HomeRow {
  readonly id: string;
  readonly smart: boolean;
  /** The recipe of a Surprise Me row. */
  readonly mode?: string;
}

// The same shuffle for the same seed, so the day's draw holds all day.
function seededShuffle<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = (seed | 0) >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]] as [T, T];
  }
  return out;
}

/** Surprise Me's recipes for the local day of `now`. */
export function surpriseModes(count: unknown, now: number, offsetMinutes = 0): string[] {
  const local = new Date(now + offsetMinutes * 60_000);
  const day =
    local.getUTCFullYear() * 10_000 + (local.getUTCMonth() + 1) * 100 + local.getUTCDate();
  const wanted = typeof count === "number" && count > 0 ? count : 2 + (day % 3);
  return seededShuffle(SURPRISE_MODES, day).slice(0, wanted);
}

export interface HomeVisibility {
  /** The smart shelves the Home shows, by id: on, not hidden, and visible. */
  smartShown(): ReadonlySet<string>;
  /** The Home's rows in order: the shelves on, not hidden and visible, the smart shelves shown (or
   *  Surprise Me's), in the unified order or by group, the pinned ones first. */
  order(): readonly HomeRow[];
  /** Whether the shelf's pin rule holds now; never without a rule. */
  pinned(shelf: Ruled): boolean;
  /** Whether the shelf's collapse rule holds now, while the auto-collapse switch is on. */
  collapsed(shelf: Ruled): boolean;
  /** Hears the shelves shown change, and the readings the pins and collapses read. */
  subscribe(listener: () => void): () => void;
  teardown(): void;
}

export interface HomeVisibilityOptions {
  readonly document: DocumentSource;
  readonly rules: Visibility;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  /** At the hour a smart shelf's visibility can change, with the shelves that read the clock. */
  readonly onBoundary?: (shelfIds: readonly string[]) => void;
  /** Whether the recents row shows a shelf, and the regular shelf it shows. */
  readonly recents?: RecentsUse;
}

export interface RecentsUse {
  inUse(): boolean;
  shelf(): string | undefined;
  subscribe(listener: () => void): () => void;
}

const hasRules = (tree: unknown) =>
  Array.isArray((tree as { rules?: unknown } | undefined)?.rules) &&
  ((tree as { rules: unknown[] }).rules.length ?? 0) > 0;

export function homeVisibility(o: HomeVisibilityOptions): HomeVisibility {
  const listeners = new Set<() => void>();
  let shown = new Set<string>();
  let surprise: string[] = [];
  let cancelTimer: (() => void) | undefined;
  let ended = false;

  // The document's shelves, read once for each document: a change brings another one.
  let read: { readonly doc: unknown; readonly shelves: readonly CanonicalShelf[] } | undefined;
  function shelves(): readonly CanonicalShelf[] {
    const doc = o.document.current();
    if (read?.doc !== doc) read = { doc, shelves: canonicalShelves(doc as Stored) };
    return read.shelves;
  }
  const stored = (kind: StoredKind) => shelves().filter((s) => s.stored === kind);
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  // Every shelf, on or not, sets the next hour; the smart shelves only while they are on.
  function schedule(): void {
    cancelTimer?.();
    cancelTimer = undefined;
    if (ended) return;
    const doc = o.document.current() as Doc;
    let earliest: number | undefined;
    const sooner = (next: number | undefined) => {
      if (next !== undefined && (earliest === undefined || next < earliest)) earliest = next;
    };
    const clocked: string[] = [];
    if (doc.smartShelvesEnabled === true)
      for (const shelf of stored("smart")) {
        const next = o.rules.nextShowChange(judgedEntry(shelf), true);
        if (next === undefined) continue;
        clocked.push(String(shelf.id));
        sooner(next);
      }
    for (const shelf of stored("shelf")) sooner(o.rules.nextShowChange(judgedEntry(shelf)));
    if (earliest === undefined) return;
    const wait = Math.max(SHORTEST_WAIT_MS, earliest - o.environment.clock.now());
    cancelTimer = o.environment.timers.set(wait, () => {
      cancelTimer = undefined;
      if (clocked.length) o.onBoundary?.(clocked);
      judge(true);
    });
  }

  function surpriseOf(doc: Doc): string[] {
    if (doc.smartShelvesEnabled !== true || doc.smartSurpriseMe !== true) return [];
    const now = o.environment.clock.now();
    const offset = localClock(o.environment.clock).offsetMinutes(now);
    return surpriseModes(doc.smartSurpriseMeCount, now, offset);
  }

  function judge(tell = false): void {
    const doc = o.document.current() as Doc;
    const drawn = surpriseOf(doc);
    const surprised = drawn.join() !== surprise.join();
    surprise = drawn;
    const next = new Set(
      stored("smart")
        .filter((s) => s.fields.enabled !== false && s.fields.hidden !== true)
        .filter((s) => o.rules.shows(judgedEntry(s), true))
        .map((s) => String(s.id)),
    );
    const changed = next.size !== shown.size || [...next].some((id) => !shown.has(id));
    shown = next;
    schedule();
    if (changed || surprised || tell) notify();
  }

  const stops = [
    o.document.subscribe(() => judge()),
    // The readings move the shelves shown, the pins and the collapses at once.
    o.rules.subscribe(() => judge(true)),
    ...(o.recents ? [o.recents.subscribe(() => notify())] : []),
  ];
  judge();

  const pinned = (shelf: Ruled) => hasRules(shelf.autoPin) && o.rules.holds(shelf.autoPin);

  function order(): HomeRow[] {
    const doc = o.document.current() as Doc;
    const byId = new Map(shelves().map((s) => [String(s.id), s.fields as Ruled]));
    const inRecents = o.recents?.inUse() ? o.recents.shelf() : undefined;
    const regular: HomeRow[] = stored("shelf")
      .filter((s) => s.fields.enabled !== false && s.fields.hidden !== true)
      .filter((s) => String(s.id) !== inRecents)
      .filter((s) => o.rules.shows(judgedEntry(s)))
      .map((s) => ({ id: String(s.id), smart: false }));
    let smart: HomeRow[] = [];
    if (doc.smartShelvesEnabled === true)
      smart = surprise.length
        ? surprise.map((mode) => ({ id: `${SURPRISE_PREFIX}${mode}`, smart: true, mode }))
        : stored("smart")
            .map((s) => String(s.id))
            .filter((id) => shown.has(id))
            .map((id) => ({ id, smart: true }));
    let rows: HomeRow[];
    if (doc.unifiedListEnabled === true) {
      const pending = new Map([...regular, ...smart].map((r) => [r.id, r]));
      rows = [];
      for (const id of (doc.allShelvesOrder ?? []) as string[]) {
        const row = pending.get(id);
        if (!row) continue;
        rows.push(row);
        pending.delete(id);
      }
      rows.push(...pending.values());
    } else {
      const recentsHidden = doc.hideRecents === true && o.recents?.inUse() !== true;
      const normalFirst = doc.smartShelvesAtBottom === true || recentsHidden;
      rows = normalFirst ? [...regular, ...smart] : [...smart, ...regular];
    }
    const isPinned = (r: HomeRow) => {
      const shelf = byId.get(r.id);
      return !!shelf && pinned(shelf);
    };
    return [...rows.filter(isPinned), ...rows.filter((r) => !isPinned(r))];
  }

  return {
    order,
    smartShown: () => shown,
    pinned,
    collapsed: (shelf) =>
      (o.document.current() as Doc).autoCollapseEnabled === true &&
      hasRules(shelf.autoCollapse) &&
      o.rules.holds(shelf.autoCollapse),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    teardown() {
      ended = true;
      cancelTimer?.();
      for (const stop of stops) stop();
      listeners.clear();
    },
  };
}
