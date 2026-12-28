// What a share never carries: a shelf's hidden games, friends' accounts, a controller's address,
// library folders, a card's image path and, while the user leaves them out, the game lists: the
// manual orders, the highlighted games and the app id conditions.

import { childrenOf, isParams } from "../settings/source-params";

/** What a package took out of an item. */
export type LeftOut = "hidden" | "friends" | "bluetooth" | "library" | "card_image" | "game_lists";

type Doc = Record<string, unknown>;

interface Cleaning {
  readonly gameLists: boolean;
  readonly out: Set<LeftOut>;
}

const DROP = Symbol("drop");
type Cleaned = unknown | typeof DROP;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const filled = (value: unknown) =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== "";

function dropped(c: Cleaning, why: LeftOut): typeof DROP {
  c.out.add(why);
  return DROP;
}

// A condition or rule naming a library folder keeps its category, or goes without one.
function withoutFolder(record: Doc, options: Doc, key: string, c: Cleaning): Cleaned {
  if (!filled(options[key])) return record;
  c.out.add("library");
  const { [key]: _, ...kept } = options;
  if (!filled(kept.category)) return DROP;
  return record === options ? kept : { ...record, options: kept };
}

const optionsOf = (record: Doc): Doc => (isRecord(record.options) ? record.options : {});

// The conditions and rules a share takes out whole or in part, by their type or kind.
const SPECIAL: Readonly<Record<string, (record: Doc, c: Cleaning) => Cleaned>> = {
  "filter:friends": (record, c) =>
    filled(optionsOf(record).friends) ? dropped(c, "friends") : record,
  "filter:libraryLocation": (record, c) =>
    withoutFolder(record, optionsOf(record), "libraryIds", c),
  "filter:appIdList": (record, c) => (c.gameLists ? record : dropped(c, "game_lists")),
  "kind:bluetoothConnected": (record, c) => (filled(record.mac) ? dropped(c, "bluetooth") : record),
  "kind:libraryAvailable": (record, c) => withoutFolder(record, record, "libraryId", c),
};

function specialOf(record: Doc) {
  if (typeof record.filter === "string") return SPECIAL[`filter:${record.filter}`];
  return typeof record.kind === "string" ? SPECIAL[`kind:${record.kind}`] : undefined;
}

// The fields a share takes out wherever they are.
const FIELDS: Readonly<Record<string, (c: Cleaning) => LeftOut | undefined>> = {
  hiddenAppIds: () => "hidden",
  manualOrder: (c) => (c.gameLists ? undefined : "game_lists"),
  highlightedAppIds: (c) => (c.gameLists ? undefined : "game_lists"),
  image: () => "card_image",
  heroImage: () => "card_image",
};

function cleanField(record: Doc, key: string, value: unknown, c: Cleaning): Cleaned {
  if (isParams(record, key)) return value;
  const why = FIELDS[key]?.(c);
  if (why && filled(value)) return dropped(c, why);
  return why ? DROP : clean(value, c);
}

function cleanRecord(record: Doc, c: Cleaning): Cleaned {
  const fixed = specialOf(record)?.(record, c) ?? record;
  if (!isRecord(fixed)) return DROP;
  const next: Doc = {};
  for (const [key, value] of Object.entries(fixed)) {
    const kept = cleanField(fixed, key, value, c);
    if (kept !== DROP) next[key] = kept;
  }
  return next;
}

function clean(value: unknown, c: Cleaning): Cleaned {
  if (Array.isArray(value)) return value.map((v) => clean(v, c)).filter((v) => v !== DROP);
  return isRecord(value) ? cleanRecord(value, c) : value;
}

/** The entity as a share carries it, and what it took out. */
export function shareable(entity: Doc, gameLists: boolean): { item: Doc; leftOut: LeftOut[] } {
  const c: Cleaning = { gameLists, out: new Set() };
  const { updatedAt: _, ...rest } = entity;
  const item = clean(rest, c) as Doc;
  return { item, leftOut: [...c.out] };
}

const lengthOf = (value: unknown) => (Array.isArray(value) ? value.length : 0);

const listed = (condition: Doc) => lengthOf(optionsOf(condition).appIds);

const ownCount = (value: Doc) =>
  lengthOf(value.manualOrder) +
  lengthOf(value.highlightedAppIds) +
  (value.filter === "appIdList" ? listed(value) : 0);

const countIn = (value: unknown): number =>
  childrenOf(value).reduce((n: number, v) => n + countIn(v), isRecord(value) ? ownCount(value) : 0);

/** How many games an entity's game lists name: its manual orders, highlighted games and app id
 *  conditions. */
export const gameListCount = (entity: Doc): number => countIn(entity);
