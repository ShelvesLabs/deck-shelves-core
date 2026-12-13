// The one-time copy of the Deck Shelves 3.4.x device records (dated 2026-11), and the Backup
// screen's view of the earlier line's settings. It reads the earlier line's records through a port
// that cannot write, and the folder goes as a whole when the earlier line is no longer read.
import { goingOnWithout, stateOf } from "../backups/restore-point";
import { HISTORY_KEY, listHistoryKey } from "../game-lists/lists";
import type { BackendPort, EarlierRecordsPort, StoragePort } from "../ports";
import { SECTIONS_KEY } from "../panel/sections";
import { ENTRY_PREFIX, cleanTags } from "../settings/game-lists";
import { parseSettings, type SettingsDocument, TABLE } from "../settings/model";
import type { SaveOptions } from "../settings/store";
import { SEEN_KEY } from "../usage/seen";
import { HISTORY_KEY as SHELF_HISTORY_KEY, type ShelfHistoryDay } from "../usage/statistics";
import { USAGE_KEY } from "../usage/usage";

export const MARKER_KEY = "earlier-import-v1";
const NOTICE_KEY = "earlier-import-notice-v1";
/** The earlier line's cloud copy, read once as the first sync pass's remote. */
export const EARLIER_SYNC_KEY = "deck-shelves-settings-sync-v2";
/** The earlier line's counts of device signals, kept as they were for the history to take in. */
export const EARLIER_DEVICE_HISTORY_KEY = "earlier-device-history-v1";
const SALT = /^[0-9a-f]{32}$/;
const KEY = /^[0-9a-f]{16}$/;
const UTC_DAY = /^\d{4}-\d{2}-\d{2}$/;

const asItIs = (value: unknown) => value;

const isShelfDay = (entry: unknown): entry is ShelfHistoryDay => {
  const day = entry as Partial<ShelfHistoryDay> | null;
  return (
    typeof day?.date === "string" &&
    UTC_DAY.test(day.date) &&
    Number.isFinite(day.shelves) &&
    Number.isFinite(day.games)
  );
};

// One entry a UTC day, the later of two, in the order they were kept.
function shelfDays(value: unknown): ShelfHistoryDay[] {
  if (!Array.isArray(value)) return [];
  const days = new Map<string, ShelfHistoryDay>();
  for (const { date, shelves, games } of value.filter(isShelfDay))
    days.set(date, { date, shelves, games });
  return [...days.values()];
}

// Which sections were open: only the entries that say open or closed.
const openStates = (value: unknown) =>
  value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, open]) => typeof open === "boolean"))
    : undefined;

// The records copied first, before the usage, the seen marks or the shelf history are read.
const LEDGERS: readonly [string, string, (value: unknown) => unknown][] = [
  ["ds_usage_v1", USAGE_KEY, asItIs],
  ["ds-notified-suggestions", SEEN_KEY, asItIs],
  ["ds_stats_history", SHELF_HISTORY_KEY, shelfDays],
  ["ds_device_history_v1", EARLIER_DEVICE_HISTORY_KEY, asItIs],
  ["ds-qam-sections", SECTIONS_KEY, openStates],
];
const LISTS = ["pinnedGames", "gameQueue", "gameTags"] as const;

type Doc = Record<string, unknown>;
type ListName = (typeof LISTS)[number];
type Part = "ledgers" | "records" | "lists";

export interface EarlierImportOptions {
  readonly earlier?: EarlierRecordsPort;
  readonly storage?: StoragePort;
  readonly fixtureBuild?: boolean;
}

export interface EarlierListsStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument, options?: SaveOptions): Promise<boolean>;
}

export interface EarlierImport {
  /** Settles once the usage, the suggestions ledger and the two histories are copied, or there is
   *  nothing to copy. */
  readonly ledgers: Promise<void>;
  /** The account record, then the play history under the key `historyKey` answers, asked after the
   *  account record is copied so the account can settle on it first. */
  records(historyKey: () => string | Promise<string>): Promise<void>;
  /** After the store's file read: the pinned games, the queue and the tags as this device's
   *  game-list entries. */
  lists(store: EarlierListsStore, deviceId: () => string): Promise<void>;
}

const NOTHING: EarlierImport = {
  ledgers: Promise.resolve(),
  records: async () => {},
  lists: async () => {},
};

async function readJson(earlier: EarlierRecordsPort, name: string): Promise<unknown> {
  try {
    const text = await earlier.read(name);
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === "object" && Object.keys(value as object).length === 0);

const appIds = (value: unknown): number[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((id): id is number => Number.isInteger(id) && id > 0))]
    : [];

const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);

function accountRecord(raw: unknown): Doc | undefined {
  const r: Doc = { ...(raw as Doc) };
  if (!matches(r.salt, SALT)) return undefined;
  return {
    salt: r.salt,
    ...(matches(r.last, KEY) ? { last: r.last } : {}),
    ...(matches(r.synced, KEY) ? { synced: r.synced } : {}),
    ...(r.switched === true ? { switched: true } : {}),
  };
}

function ranked(list: "pinnedGames" | "gameQueue", ids: number[], deviceId: string): Doc[] {
  const max = TABLE.fields[list]?.maxItems ?? ids.length;
  return ids.slice(0, max).map((appId, i) => ({
    id: `${ENTRY_PREFIX[list]}${appId}`,
    appId,
    rank: i + 1,
    updatedAt: 1,
    deviceId,
  }));
}

function tagEntry(id: string, list: unknown, deviceId: string): Doc[] {
  const appId = Number(id);
  const tags = Array.isArray(list) ? cleanTags(list, TABLE.limits.gameTags) : [];
  if (!Number.isInteger(appId) || appId <= 0 || tags.length === 0) return [];
  return [{ id: `${ENTRY_PREFIX.gameTags}${appId}`, appId, tags, updatedAt: 1, deviceId }];
}

function tagged(value: unknown, deviceId: string): Doc[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value as Doc).flatMap(([id, list]) => tagEntry(id, list, deviceId));
}

async function earlierLists(earlier: EarlierRecordsPort, deviceId: string) {
  const lists: Record<ListName, Doc[]> = {
    pinnedGames: ranked(
      "pinnedGames",
      appIds(await readJson(earlier, "ds-pinned-games-v1")),
      deviceId,
    ),
    gameQueue: ranked("gameQueue", appIds(await readJson(earlier, "ds-temp-queue-v1")), deviceId),
    gameTags: tagged(await readJson(earlier, "ds-custom-tags-v1"), deviceId),
  };
  return lists;
}

// Only the lists this line has nothing in.
function emptyHere(doc: Doc, found: Record<ListName, Doc[]>): Partial<Record<ListName, Doc[]>> {
  const out: Partial<Record<ListName, Doc[]>> = {};
  for (const list of LISTS)
    if (found[list].length > 0 && isEmpty(doc[list])) out[list] = found[list];
  return out;
}

/**
 * The earlier line's device records, copied once: the usage, the suggestions ledger, the shelf
 * history and the device history at once, the account record and the play history while the
 * account settles, the lists after the store's file read. A record or list of this line that holds
 * data is kept. The marker goes once all three parts ran, so a start cut short copies the rest the
 * next time and a finished one nothing again.
 */
export function earlierImport(o: EarlierImportOptions): EarlierImport {
  if (o.fixtureBuild || !o.earlier || !o.storage) return NOTHING;
  return importer(o.earlier, o.storage);
}

function importer(earlier: EarlierRecordsPort, storage: StoragePort): EarlierImport {
  const due = storage.read(MARKER_KEY).then(
    (marker) => marker === undefined,
    () => true,
  );
  const copied: string[] = [];
  const left = new Set<Part>(["ledgers", "records", "lists"]);

  async function copy(target: string, value: unknown): Promise<void> {
    if (isEmpty(value) || !isEmpty(await storage.read(target).catch(() => undefined))) return;
    await storage.write(target, value).catch(() => {});
    copied.push(target);
  }
  async function ran(part: Part): Promise<void> {
    left.delete(part);
    if (left.size === 0) await storage.write(MARKER_KEY, { copied }).catch(() => {});
  }
  // A part that answers false did not finish, and leaves the marker for a later start.
  async function step(part: Part, run: () => Promise<boolean>): Promise<void> {
    if ((await due) && (await run()) !== false) await ran(part);
  }

  return {
    ledgers: step("ledgers", async () => {
      for (const [from, to, read] of LEDGERS) await copy(to, read(await readJson(earlier, from)));
      return true;
    }),
    records: (historyKey) =>
      step("records", async () => {
        await copy("account-v1", accountRecord(await readJson(earlier, "deck-shelves-account-v1")));
        const history = appIds(await readJson(earlier, "ds-history-v1"));
        const key = await historyKey();
        await copy(`${HISTORY_KEY}:${key}`, history);
        await listHistoryKey(storage, key);
        return true;
      }),
    lists: (store, deviceId) => step("lists", () => copyLists(earlier, store, deviceId(), copied)),
  };
}

// Answers false when the lists are still to copy: no document yet, or a save that failed.
async function copyLists(
  earlier: EarlierRecordsPort,
  store: EarlierListsStore,
  deviceId: string,
  copied: string[],
): Promise<boolean> {
  const found = await earlierLists(earlier, deviceId);
  const doc = store.current();
  if (!doc) return false;
  const lists = emptyHere(doc, found);
  const names = Object.keys(lists);
  if (names.length === 0) return true;
  const next: Doc = { ...doc, ...lists };
  // Saved as they are, so the entries keep clock 1 and any device's later change wins.
  const saved = await store.save(next, { fromAnotherDevice: true });
  if (saved) copied.push(...names);
  return saved;
}

/** The import the backend made, once per import, for the notice that opens the Backup screen: the
 *  notice keeps the time of the import it told, so a new import after the backend's folder went is
 *  told again. */
export async function earlierImportNotice(o: {
  readonly backend: BackendPort;
  readonly storage?: StoragePort;
}): Promise<EarlierRecord | undefined> {
  if (!o.storage) return undefined;
  const marker = await ask(o.backend, "earlier_import_marker");
  if (!marker) return undefined;
  const told = await o.storage.read(NOTICE_KEY).catch(() => undefined);
  const at = marker.at ?? true;
  if (told === at) return undefined;
  await o.storage.write(NOTICE_KEY, at).catch(() => {});
  return importedFrom(marker);
}

/** An earlier record: its revision and when it was written, in milliseconds. */
export interface EarlierRecord {
  readonly rev: number;
  readonly updatedAt: number;
}

export interface EarlierFound extends EarlierRecord {
  readonly shelves: number;
  readonly smartShelves: number;
  readonly profiles: number;
}

export interface EarlierView {
  /** The earlier record the first start's import came from, when it copied a document. */
  readonly imported?: EarlierRecord;
  /** The earlier record "Import from Deck Shelves 3.x" brings, while there is one. */
  readonly found?: EarlierFound;
}

async function ask(
  backend: BackendPort,
  method: string,
  args: Record<string, unknown> = {},
): Promise<Doc | undefined> {
  try {
    const answer = await backend.call(method, args);
    return typeof answer === "object" && answer !== null ? (answer as Doc) : undefined;
  } catch {
    return undefined;
  }
}

const count = (value: unknown) => (typeof value === "number" ? value : 0);

function importedFrom(marker: Doc | undefined): EarlierRecord | undefined {
  const copied = marker?.copied as Doc | undefined;
  if (copied?.document !== true) return undefined;
  return { rev: count(marker?.rev), updatedAt: count(marker?.updatedAt) };
}

function foundIn(summary: Doc | undefined): EarlierFound | undefined {
  if (!summary) return undefined;
  return {
    rev: count(summary.rev),
    updatedAt: count(summary.updatedAt),
    shelves: count(summary.shelves),
    smartShelves: count(summary.smartShelves),
    profiles: count(summary.profiles),
  };
}

/**
 * What the Backup screen says of the earlier line: where the settings came from and the earlier
 * record it can import again. The import takes its safety snapshot in the backend, keeps this
 * device's own fields and game lists, and the new document shows at once.
 */
export function earlierSettings(o: {
  readonly backend: BackendPort;
  readonly show: (doc: SettingsDocument) => void;
  readonly fixtureBuild?: boolean;
  /** Whether the import goes on after its restore point could not be saved; it stops without. */
  readonly goOnWithout?: () => Promise<boolean>;
}) {
  return {
    async read(): Promise<EarlierView> {
      if (o.fixtureBuild) return {};
      const [marker, summary] = await Promise.all([
        ask(o.backend, "earlier_import_marker"),
        ask(o.backend, "earlier_settings"),
      ]);
      return { imported: importedFrom(marker), found: foundIn(summary) };
    },
    async importAgain(): Promise<SettingsDocument | undefined> {
      if (o.fixtureBuild) return undefined;
      const run = (unprotected: boolean) =>
        ask(o.backend, "import_earlier_settings", { unprotected });
      const state = stateOf(await goingOnWithout(run, o.goOnWithout ?? (async () => false)));
      if (state === undefined) return undefined;
      const next = parseSettings(state).document;
      o.show(next);
      return next;
    },
  };
}

export type EarlierSettings = ReturnType<typeof earlierSettings>;
