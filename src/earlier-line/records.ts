// The one-time copy of the Deck Shelves 3.4.x device records (dated 2026-11). It reads the earlier
// line's records through a port that cannot write, and the folder goes as a whole when the earlier
// line is no longer read.
import type { BackendPort, EarlierRecordsPort, StoragePort } from "../ports";
import { ENTRY_PREFIX, cleanTags } from "../settings/game-lists";
import { type SettingsDocument, TABLE } from "../settings/model";
import type { SaveOptions } from "../settings/store";

export const MARKER_KEY = "earlier-import-v1";
const NOTICE_KEY = "earlier-import-notice-v1";
/** The earlier line's cloud copy, read once as the first sync pass's remote. */
export const EARLIER_SYNC_KEY = "deck-shelves-settings-sync-v2";
const SALT = /^[0-9a-f]{32}$/;
const KEY = /^[0-9a-f]{16}$/;

// Earlier record -> this line's record. Caches, the settings cache, the save result and the
// pre-trigger copy are not carried.
const COPIED: readonly [string, string][] = [
  ["ds_usage_v1", "usage-v1"],
  ["ds_device_history_v1", "device-history-v1"],
  ["ds-notified-suggestions", "notified-suggestions-v1"],
];

export interface EarlierRecordsOptions {
  readonly earlier?: EarlierRecordsPort;
  readonly storage?: StoragePort;
  /** The key the play history is kept under for the signed-in account, once it is known: asked
   *  after the account record is copied, so the account can settle on it first. */
  readonly historyKey: () => string | Promise<string>;
  readonly fixtureBuild?: boolean;
}

export interface EarlierListsStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument, options?: SaveOptions): Promise<boolean>;
}

type Doc = Record<string, unknown>;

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

function accountRecord(raw: unknown): Doc | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Doc;
  if (typeof r.salt !== "string" || !SALT.test(r.salt)) return undefined;
  const out: Doc = { salt: r.salt };
  if (typeof r.last === "string" && KEY.test(r.last)) out.last = r.last;
  if (typeof r.synced === "string" && KEY.test(r.synced)) out.synced = r.synced;
  if (r.switched === true) out.switched = true;
  return out;
}

/**
 * Copies the earlier account record, play history, usage statistics, device history and
 * suggestions ledger into this line's records, once; a record of this line that holds data is
 * kept. Answers whether it ran.
 */
export async function importEarlierRecords(o: EarlierRecordsOptions): Promise<boolean> {
  const { earlier, storage } = o;
  if (o.fixtureBuild || !earlier || !storage) return false;
  if ((await storage.read(MARKER_KEY).catch(() => undefined)) !== undefined) return false;
  const copied: string[] = [];
  async function copy(target: string, value: unknown): Promise<void> {
    if (isEmpty(value)) return;
    const mine = await storage?.read(target).catch(() => undefined);
    if (!isEmpty(mine)) return;
    await storage?.write(target, value).catch(() => {});
    copied.push(target);
  }
  await copy("account-v1", accountRecord(await readJson(earlier, "deck-shelves-account-v1")));
  const history = appIds(await readJson(earlier, "ds-history-v1"));
  await copy(`play-history-v1:${await o.historyKey()}`, history.length > 0 ? history : undefined);
  for (const [from, to] of COPIED) await copy(to, await readJson(earlier, from));
  await storage.write(MARKER_KEY, { copied }).catch(() => {});
  return true;
}

/**
 * After the store's file read: the earlier pinned games, temporary queue and custom tags as this
 * device's game-list entries with clock 1, in the earlier order; a list of this line that holds
 * data is kept.
 */
export async function importEarlierLists(o: {
  readonly earlier?: EarlierRecordsPort;
  readonly store: EarlierListsStore;
  readonly deviceId: () => string;
  readonly fixtureBuild?: boolean;
}): Promise<boolean> {
  const doc = o.store.current();
  if (o.fixtureBuild || !o.earlier || !doc) return false;
  const deviceId = o.deviceId();
  const next: Doc = { ...doc };
  let changed = false;
  const ranked = (list: "pinnedGames" | "gameQueue", ids: number[]) => {
    if (ids.length === 0 || !isEmpty(doc[list])) return;
    const max = TABLE.fields[list]?.maxItems ?? ids.length;
    next[list] = ids.slice(0, max).map((appId, i) => ({
      id: `${ENTRY_PREFIX[list]}${appId}`,
      appId,
      rank: i + 1,
      updatedAt: 1,
      deviceId,
    }));
    changed = true;
  };
  ranked("pinnedGames", appIds(await readJson(o.earlier, "ds-pinned-games-v1")));
  ranked("gameQueue", appIds(await readJson(o.earlier, "ds-temp-queue-v1")));
  const tags = await readJson(o.earlier, "ds-custom-tags-v1");
  if (tags && typeof tags === "object" && isEmpty(doc.gameTags)) {
    const bounds = TABLE.limits.gameTags;
    const entries = Object.entries(tags as Doc).flatMap(([id, list]) => {
      const appId = Number(id);
      const clean = Array.isArray(list) ? cleanTags(list, bounds) : [];
      if (!Number.isInteger(appId) || appId <= 0 || clean.length === 0) return [];
      return [
        { id: `${ENTRY_PREFIX.gameTags}${appId}`, appId, tags: clean, updatedAt: 1, deviceId },
      ];
    });
    if (entries.length > 0) {
      next.gameTags = entries;
      changed = true;
    }
  }
  if (!changed) return false;
  // Saved as they are, so the entries keep clock 1 and any device's later change wins.
  return o.store.save(next, { fromAnotherDevice: true });
}

/** The import the backend made, once, for the notice that opens the Backup screen. */
export async function earlierImportNotice(o: {
  readonly backend: BackendPort;
  readonly storage?: StoragePort;
}): Promise<{ readonly rev?: number; readonly updatedAt?: number } | undefined> {
  if (!o.storage || (await o.storage.read(NOTICE_KEY).catch(() => undefined)) !== undefined)
    return undefined;
  let marker: Doc | undefined;
  try {
    marker = (await o.backend.call("earlier_import_marker", {})) as Doc | undefined;
  } catch {
    return undefined;
  }
  if (!marker) return undefined;
  await o.storage.write(NOTICE_KEY, true).catch(() => {});
  const copied = marker.copied as Doc | undefined;
  if (copied?.document !== true) return undefined;
  return {
    rev: marker.rev as number | undefined,
    updatedAt: marker.updatedAt as number | undefined,
  };
}
