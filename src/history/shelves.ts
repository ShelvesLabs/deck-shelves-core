// How the shelves changed: one event per change a command committed, one per import, restore,
// profile switch, pack or sync, and one snapshot of every shelf a day.
import type { Clock, Data } from "@shelveslabs/data";
import { localDay } from "@shelveslabs/data/history";
import { daysBefore } from "../local-time";
import type { Collector } from "./collector";
import {
  SHELVES,
  type ShelfEventRecord,
  type ShelfSnapshot,
  type ShelvesDay,
  type ShelvesMonth,
} from "./datasets";
import { monthsBetween } from "./reads";

type Doc = Record<string, unknown>;

export type ShelfOrigin = "user" | "import" | "restore" | "profile" | "sync" | "pack";

/** In the order a change of several kinds is named by the first it holds. */
export const KINDS = [
  "created",
  "removed",
  "renamed",
  "reordered",
  "look",
  "filter",
  "sort",
  "visibility",
  "composition",
  "profile",
] as const;

export type ShelfKind = (typeof KINDS)[number];

const FIELD_KIND: Readonly<Record<string, ShelfKind>> = {
  title: "renamed",
  source: "filter",
  mode: "filter",
  manualOrder: "filter",
  sort: "sort",
  sortReverse: "sort",
  manualBaseSort: "sort",
  manualBaseSortReverse: "sort",
  randomHoldHours: "sort",
  enabled: "visibility",
  hidden: "visibility",
  visibility: "visibility",
  autoPin: "visibility",
  autoCollapse: "visibility",
  hiddenAppIds: "visibility",
};

const rows = (doc: Doc | undefined): Doc[] => [
  ...((doc?.shelves as Doc[] | undefined) ?? []),
  ...((doc?.smartShelves as Doc[] | undefined) ?? []),
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isComposite = (source: unknown) => (source as Doc | undefined)?.type === "composite";

function fieldKind(field: string, before: Doc, after: Doc): ShelfKind {
  if (field === "source" && (isComposite(before.source) || isComposite(after.source)))
    return "composition";
  return FIELD_KIND[field] ?? "look";
}

/** The kinds a shelf's change holds, in their order. */
export function kindsOf(before: Doc, after: Doc): ShelfKind[] {
  const kinds = new Set<ShelfKind>();
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (field !== "updatedAt" && !same(before[field], after[field]))
      kinds.add(fieldKind(field, before, after));
  }
  return KINDS.filter((k) => kinds.has(k));
}

const orderOf = (doc: Doc | undefined): string[] =>
  Array.isArray(doc?.allShelvesOrder) && doc.unifiedListEnabled === true
    ? (doc.allShelvesOrder as string[])
    : rows(doc).map((r) => String(r.id));

type Change = Omit<ShelfEventRecord, "at" | "origin">;

const byId = (doc: Doc | undefined) => new Map(rows(doc).map((r) => [String(r.id), r]));

const titleOf = (row: Doc | undefined) => String(row?.title ?? "");

function shelfChanges(before: Doc | undefined, after: Doc | undefined): Change[] {
  const was = byId(before);
  const now = byId(after);
  const changed = [...now].flatMap(([id, row]) => {
    const old = was.get(id);
    const kinds: ShelfKind[] = old ? kindsOf(old, row) : ["created"];
    return kinds.map((kind) => ({ kind, shelf: id, title: titleOf(row) }));
  });
  const removed = [...was]
    .filter(([id]) => !now.has(id))
    .map(([id, row]): Change => ({ kind: "removed", shelf: id, title: titleOf(row) }));
  return [...changed, ...removed];
}

function reordering(before: Doc | undefined, after: Doc | undefined): Change[] {
  const a = orderOf(before).filter((id) => orderOf(after).includes(id));
  const b = orderOf(after).filter((id) => a.includes(id));
  const moved = b.find((id, i) => a[i] !== id);
  if (moved === undefined) return [];
  const row = rows(after).find((r) => String(r.id) === moved);
  return [{ kind: "reordered", shelf: moved, title: titleOf(row) }];
}

/** What a committed change records: each shelf's own for the user, else one of its origin. */
export function eventsOf(before: Doc | undefined, after: Doc | undefined, origin: ShelfOrigin) {
  const changes = [...shelfChanges(before, after), ...reordering(before, after)];
  if (origin === "user" || changes.length === 0) return changes;
  const kinds = new Set(changes.map((c) => c.kind));
  const kind = origin === "profile" ? "profile" : (KINDS.find((k) => kinds.has(k)) as ShelfKind);
  return [{ kind }];
}

function snapshotOf(row: Doc, smart: boolean, games: number | undefined): ShelfSnapshot {
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    smart,
    enabled: row.enabled !== false,
    hidden: row.hidden === true,
    highlighted: row.highlightFirst === true || row.highlightAll === true,
    // An unset or broken limit holds 20 cards, as the statistics count it.
    slots: Math.max(0, Math.trunc(Number(row.limit ?? 20) || 20)),
    ...(games === undefined ? {} : { games }),
  };
}

/** The day's snapshot of every shelf, with the games of its last result. */
export function dayOf(
  doc: Doc,
  day: string,
  games: (id: string) => number | undefined,
): ShelvesDay {
  const of = (list: unknown, smart: boolean) =>
    ((list as Doc[] | undefined) ?? []).map((row) => snapshotOf(row, smart, games(String(row.id))));
  return { day, shelves: [...of(doc.shelves, false), ...of(doc.smartShelves, true)] };
}

const EMPTY: ShelvesMonth = { events: [], days: [] };

const withEvents = (month: ShelvesMonth | undefined, events: readonly ShelfEventRecord[]) => ({
  ...(month ?? EMPTY),
  events: [...(month ?? EMPTY).events, ...events],
});

// A day already kept stays: the first Home draw of the day decides it.
const withDay = (month: ShelvesMonth | undefined, day: ShelvesDay): ShelvesMonth => {
  const base = month ?? EMPTY;
  if (base.days.some((d) => d.day === day.day)) return base;
  return { ...base, days: [...base.days, day] };
};

/** One day of the earlier line's shelf history and of this one's, as the statistics read it. */
export interface ShelfCounts {
  readonly date: string;
  readonly shelves: number;
  readonly games: number;
}

const shown = (s: ShelfSnapshot) => s.enabled && !s.hidden;

function countsOf(day: ShelvesDay): ShelfCounts {
  const list = day.shelves ?? [];
  const slots = list.filter(shown).reduce((total, s) => total + s.slots, 0);
  return { date: day.day, shelves: day.count ?? list.length, games: day.slots ?? slots };
}

export interface ShelvesOptions {
  readonly data: Data;
  readonly collector: Collector;
  readonly clock: Clock;
  readonly document: () => Doc | undefined;
  readonly games: (shelfId: string) => number | undefined;
}

const DAYS_READ = 90;
const MONTHS_BACK = 366;

export function shelfRecords(o: ShelvesOptions) {
  let snapshotDay: string | undefined;
  const today = () => localDay(o.clock, o.clock.now());

  function keep(month: string, change: (current: ShelvesMonth | undefined) => ShelvesMonth) {
    o.collector.defer(async (account) => {
      const saved = await o.data.transaction((t) =>
        t.update(SHELVES, change, { account, id: month }),
      );
      return saved.ok;
    });
  }

  function snapshot() {
    const doc = o.document();
    const day = today();
    if (!doc || snapshotDay === day) return;
    snapshotDay = day;
    o.collector.touch();
    const kept = dayOf(doc, day, o.games);
    keep(day.slice(0, 7), (current) => withDay(current, kept));
  }

  async function monthDays(account: string, id: string) {
    const read = await o.data.readDocument(SHELVES, { account, id });
    return read.ok ? (read.value?.value.days ?? []) : [];
  }

  async function newestDays(account: string): Promise<ShelvesDay[]> {
    const end = today();
    const months = monthsBetween(daysBefore(end, MONTHS_BACK), end);
    return (await Promise.all(months.map((id) => monthDays(account, id)))).flat();
  }

  return {
    /** A change committed: its events, with the titles they had. */
    committed(before: Doc | undefined, after: Doc | undefined, origin: ShelfOrigin) {
      const at = o.clock.now();
      const events = eventsOf(before, after, origin).map((e) => ({ ...e, at, origin }));
      if (events.length) keep(today().slice(0, 7), (current) => withEvents(current, events));
    },
    snapshot,
    /** The newest 90 days with a snapshot, oldest first; today's is recorded, and the statistics
     *  add it themselves, so nothing waits for its write. */
    async days(account: string | undefined): Promise<ShelfCounts[]> {
      snapshot();
      if (!account) return [];
      const out = await newestDays(account);
      out.sort((a, b) => a.day.localeCompare(b.day));
      return out.slice(-DAYS_READ).map(countsOf);
    },
    reload() {
      snapshotDay = undefined;
    },
  };
}

export type ShelfRecords = ReturnType<typeof shelfRecords>;
