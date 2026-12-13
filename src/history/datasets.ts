// The datasets of the history, as the backend declares them too: the same ids, versions, scopes
// and rules on both sides. Counts live in history segments; what is not a number (a shelf's title,
// a game's name, a recap) lives in plain documents.
import type { Dataset } from "@shelveslabs/data";
import { type HistoryDataset, historyDataset } from "@shelveslabs/data/history";

export const USAGE = historyDataset({ id: "ds.usage" });
export const LAUNCHES = historyDataset({ id: "ds.launches" });
/** The observations of each app's playtime after its first one. */
export const PLAYTIME_LATER = historyDataset({ id: "ds.playtime", observed: ["playtime"] });
/** Each app's first observed playtime, written once, so the stop of a game rewrites only the
 *  month's later observations. */
export const PLAYTIME_FIRST = historyDataset({ id: "ds.playtime.first", observed: ["playtime"] });
/** Both parts of the playtime, which a read joins; the coverage read is the first part's. */
export const PLAYTIME: readonly HistoryDataset[] = [PLAYTIME_LATER, PLAYTIME_FIRST];
export const LIBRARY_COUNTS = [
  "total",
  "steam",
  "nonSteam",
  "installed",
  "favorites",
  "hidden",
  "played",
  "neverPlayed",
  "verified",
  "playable",
  "unsupported",
  "unknown",
] as const;
export const LIBRARY = historyDataset({ id: "ds.library", observed: [...LIBRARY_COUNTS] });
export const DISCOVERY = historyDataset({ id: "ds.discovery" });

/** The history datasets, whose records a range query joins. */
export const SEGMENTED: readonly HistoryDataset[] = [
  USAGE,
  LAUNCHES,
  ...PLAYTIME,
  LIBRARY,
  DISCOVERY,
];

type Doc = Record<string, unknown>;

const isDoc = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown) => isText(value) && DAY.test(value);
const listOf = (value: unknown, check: (item: unknown) => boolean) =>
  Array.isArray(value) && value.every(check);

export interface ShelfEventRecord {
  readonly at: number;
  readonly kind: string;
  readonly origin: string;
  readonly shelf?: string;
  readonly title?: string;
}

export interface ShelfSnapshot {
  readonly id: string;
  readonly title: string;
  readonly smart: boolean;
  readonly enabled: boolean;
  readonly hidden: boolean;
  readonly highlighted: boolean;
  readonly slots: number;
  /** The games of its last result; left out when it had none. */
  readonly games?: number;
}

/** One day's shelves; a day the earlier line kept has its counts alone, by its UTC day. */
export interface ShelvesDay {
  readonly day: string;
  readonly utc?: boolean;
  readonly shelves?: readonly ShelfSnapshot[];
  readonly count?: number;
  readonly slots?: number;
}

/** A month of shelf events and daily snapshots, under the month `YYYY-MM`. */
export interface ShelvesMonth {
  readonly events: readonly ShelfEventRecord[];
  readonly days: readonly ShelvesDay[];
}

const isEvent = (value: unknown) =>
  isDoc(value) &&
  Number.isFinite(value.at) &&
  isText(value.kind) &&
  isText(value.origin) &&
  optional(value.shelf, isText) &&
  optional(value.title, isText);

const isSnapshot = (value: unknown) =>
  isDoc(value) &&
  isText(value.id) &&
  isText(value.title) &&
  [value.smart, value.enabled, value.hidden, value.highlighted].every(
    (f) => typeof f === "boolean",
  ) &&
  isCount(value.slots) &&
  optional(value.games, isCount);

const isShelvesDay = (value: unknown) =>
  isDoc(value) &&
  isDay(value.day) &&
  optional(value.utc, (u) => typeof u === "boolean") &&
  optional(value.shelves, (s) => listOf(s, isSnapshot)) &&
  optional(value.count, isCount) &&
  optional(value.slots, isCount);

export const isShelvesMonth = (value: unknown): value is ShelvesMonth =>
  isDoc(value) && listOf(value.events, isEvent) && listOf(value.days, isShelvesDay);

const eventKey = (e: ShelfEventRecord) => JSON.stringify([e.at, e.kind, e.origin, e.shelf ?? ""]);

/** Both devices' events once each, oldest first; on one day, the stored snapshot stays. */
export function joinMonths(stored: ShelvesMonth | undefined, incoming: ShelvesMonth): ShelvesMonth {
  const events = new Map<string, ShelfEventRecord>();
  for (const e of [...(stored?.events ?? []), ...incoming.events]) events.set(eventKey(e), e);
  const days = new Map<string, ShelvesDay>();
  for (const d of [...incoming.days, ...(stored?.days ?? [])]) days.set(d.day, d);
  return {
    events: [...events.values()].sort((a, b) => a.at - b.at),
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export const SHELVES: Dataset<ShelvesMonth> = {
  id: "ds.shelves",
  version: 1,
  scope: "account",
  durability: "essential",
  section: "history",
  validate: isShelvesMonth,
  reconcile: { merge: joinMonths, replace: (_, incoming) => incoming },
};

/** What a record names of a game; no art, store answer or description. */
export interface GameReference {
  readonly name: string;
  readonly steam: boolean;
  /** The day it was last refreshed. */
  readonly day: string;
}

export interface Games {
  readonly apps: Readonly<Record<string, GameReference>>;
}

const isReference = (value: unknown) =>
  isDoc(value) && isText(value.name) && typeof value.steam === "boolean" && isDay(value.day);

export const isGames = (value: unknown): value is Games =>
  isDoc(value) && isDoc(value.apps) && Object.values(value.apps).every(isReference);

// The newer refresh of each game wins, so a rename on either device is kept.
function joinGames(stored: Games | undefined, incoming: Games): Games {
  const apps: Record<string, GameReference> = { ...stored?.apps };
  for (const [id, ref] of Object.entries(incoming.apps))
    if (!apps[id] || apps[id].day <= ref.day) apps[id] = ref;
  return { apps };
}

export const GAMES: Dataset<Games> = {
  id: "ds.games",
  version: 1,
  scope: "account",
  durability: "essential",
  section: "history",
  validate: isGames,
  reconcile: { merge: joinGames, replace: (_, incoming) => incoming },
};

/** One summary another plugin's history provider gave, as it gave it. */
export interface ExternalSummary {
  readonly metric: string;
  readonly period: string;
  readonly coverage: unknown;
  readonly value: unknown;
  readonly revision: string;
  readonly schemaVersion: number;
  readonly readAt: number;
}

/** A provider's summaries, under the provider's id. */
export interface External {
  readonly provider: string;
  readonly summaries: readonly ExternalSummary[];
}

const isSummary = (value: unknown) =>
  isDoc(value) &&
  isText(value.metric) &&
  isText(value.period) &&
  isText(value.revision) &&
  isCount(value.schemaVersion) &&
  Number.isFinite(value.readAt);

export const isExternal = (value: unknown): value is External =>
  isDoc(value) && isText(value.provider) && listOf(value.summaries, isSummary);

const newer = (stored: External | undefined, incoming: External) =>
  stored &&
  Math.max(0, ...stored.summaries.map((s) => s.readAt)) >
    Math.max(0, ...incoming.summaries.map((s) => s.readAt))
    ? stored
    : incoming;

export const EXTERNAL: Dataset<External> = {
  id: "ds.external",
  version: 1,
  scope: "account",
  durability: "essential",
  section: "history",
  validate: isExternal,
  reconcile: { merge: newer, replace: (_, incoming) => incoming },
};

/** One edition of the recap, under its year; the recap itself defines the rest of its fields. */
export interface ArchivedRecap {
  readonly year: number;
  readonly revision: number;
  readonly [field: string]: unknown;
}

export const isRecap = (value: unknown): value is ArchivedRecap =>
  isDoc(value) && Number.isInteger(value.year) && isCount(value.revision);

const laterRecap = (stored: ArchivedRecap | undefined, incoming: ArchivedRecap) =>
  stored && stored.revision > incoming.revision ? stored : incoming;

export const REWIND: Dataset<ArchivedRecap> = {
  id: "ds.rewind",
  version: 1,
  scope: "account",
  durability: "essential",
  section: "archives",
  validate: isRecap,
  reconcile: { merge: laterRecap, replace: (_, incoming) => incoming },
};

/** The earlier line's records as they were, whose account nothing proves. */
export interface EarlierRecords {
  /** The apps the earlier line launched, with no date. */
  readonly launched: readonly number[];
  /** The earlier line's counts of device signals, shown nowhere. */
  readonly device?: unknown;
  readonly copiedAt: number;
}

const isAppId = (value: unknown) => Number.isInteger(value) && (value as number) > 0;

export const isEarlier = (value: unknown): value is EarlierRecords =>
  isDoc(value) && listOf(value.launched, isAppId) && Number.isFinite(value.copiedAt);

export const EARLIER: Dataset<EarlierRecords> = {
  id: "ds.earlier",
  version: 1,
  scope: "device",
  durability: "essential",
  section: "history",
  validate: isEarlier,
  reconcile: {
    merge: (stored, incoming) => stored ?? incoming,
    replace: (_, incoming) => incoming,
  },
};

/** Every dataset of the history, in the order the backend lists them. */
export const HISTORY_DATASETS: readonly Dataset[] = [
  USAGE,
  LAUNCHES,
  ...PLAYTIME,
  SHELVES,
  LIBRARY,
  DISCOVERY,
  GAMES,
  EXTERNAL,
  REWIND,
  EARLIER,
];
