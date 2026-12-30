// One copy of the settings in the account's roaming storage, merged with each device's own per
// entity. Each device keeps its own active profile and the fields local to it, and nothing that
// names an account leaves the device.
import type { EnvironmentPort, Logger, RoamingStoragePort, StoragePort } from "../ports";
import { takeSnapshot } from "../profiles/profiles";
import { fieldsOf, parseSettings, SCHEMA_VERSION, type SettingsDocument } from "../settings/model";
import { isParams } from "../settings/source-params";
import { canonical } from "../settings/stamp";
import { FIXTURE_TAG, type SaveOptions } from "../settings/store";
import { type CopiesFound, syncCopies } from "./copies";
import { GAME_LIST_ENTRY, mergeSettings } from "./merge";

export const SYNC_KEY = "deck-shelves-core-sync-v1";
/** The accounts the user keeps only the latest copy of, as chosen on this device. */
export const LATEST_KEY = "sync-latest-v1";
/** The longest copy written when the place does not say what it keeps intact. */
export const DEFAULT_CEILING = 256 * 1024;
const PUSH_DEBOUNCE_MS = 4_000;
// The roaming storage may surface another device's copy only on a client lifecycle event.
const PULL_INTERVAL_MS = 3 * 60_000;
const ACTIVE_PROFILE = "syncActiveProfile";
const LOCAL_ONLY = fieldsOf("localOnly");
const GAME_LISTS = ["pinnedGames", "gameQueue", "gameTags"];
const CLOCKS = new Set(["rev", "updatedAt", "preferencesUpdatedAt", "syncTombstones"]);
const SYNC_CLOCKS = new Set(["preferencesUpdatedAt", "syncTombstones"]);
const VERIFY_WAIT_MS = 200;
const VERIFY_ATTEMPTS = 5;
const KEEP_LATEST = "cloudSyncKeepLatestOnly";

type Doc = Record<string, unknown>;
type CloudCopy = { updatedAt: number; settings: Doc };
type Remote = { settings: SettingsDocument; active: string | null } | undefined;

export type SyncNotice = "applied" | "tooLarge" | "gameListsTooLarge";

export interface SyncStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument, options?: SaveOptions): Promise<boolean>;
  subscribe(listener: (doc: SettingsDocument) => void): () => void;
}

export interface SyncAccount {
  settled(): Promise<void>;
  /** The settled round, or undefined while the account is read again after a change. */
  round(): number | undefined;
  /** The settled round's key; undefined while the account is unknown. */
  currentKey(): string | undefined;
  syncHeld(): boolean;
  markSynced(): void;
  onSyncResumed(listener: () => void): () => void;
}

export interface SyncOptions {
  readonly roaming?: RoamingStoragePort;
  readonly store: SyncStore;
  readonly account: SyncAccount;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  /** The plugin's private storage. */
  readonly storage?: StoragePort;
  readonly isActingCopy: () => boolean;
  /** Hears this copy come to hold the roaming copy, for a pass at once. */
  readonly gained?: (listener: () => void) => () => void;
  /** The earlier line's cloud copy, read once when this line's key holds nothing. */
  readonly earlierCopy?: () => Promise<string | undefined>;
  readonly notify?: (notice: SyncNotice) => void;
  readonly log?: Logger;
  readonly fixtureBuild?: boolean;
}

const activeOf = (doc: SettingsDocument | undefined): string | null => {
  const name = doc?.activeProfileName;
  return typeof name === "string" && name ? name : null;
};

function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === "object") {
    const out: Doc = {};
    for (const [key, v] of Object.entries(value)) if (v != null) out[key] = withoutNulls(v);
    return out;
  }
  return value;
}

export function payloadOf(doc: SettingsDocument, active: string | null): Doc {
  const out: Doc = { ...doc };
  for (const field of [...LOCAL_ONLY, ACTIVE_PROFILE, FIXTURE_TAG]) delete out[field];
  const payload = withoutNulls(out) as Doc;
  if (active) payload[ACTIVE_PROFILE] = active;
  return payload;
}

// What a push is due for: the payload, and the choice the account hears of beside it.
const toldJson = (doc: SettingsDocument) =>
  JSON.stringify([payloadOf(doc, activeOf(doc)), doc[KEEP_LATEST] ?? null]);

// Empty values read as an absent field.
function isEmpty(value: unknown): boolean {
  if (Array.isArray(value)) return value.every((x) => x === false);
  return !!value && typeof value === "object" && Object.keys(value).length === 0;
}

const isOff = (value: unknown) => value === false || isEmpty(value);

/** Whether a value says nothing, so its field reads as an absent one. */
type Silent = (value: unknown) => boolean;

// The names of a plugin's values say nothing here, so none of them reads as a clock.
const compared = (record: Doc, key: string, silent: Silent): unknown =>
  isParams(record, key) ? canonical(record[key]) : withoutClocks(record[key], silent);

function withoutClocks(value: unknown, silent: Silent = isOff): unknown {
  if (Array.isArray(value)) return value.map((each) => withoutClocks(each, silent));
  if (!value || typeof value !== "object") return value;
  const out: Doc = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Doc)[key];
    if (!CLOCKS.has(key) && !silent(v)) out[key] = compared(value as Doc, key, silent);
  }
  return out;
}

// Clocks and key order move on every merge; only a change the user can see is worth telling.
const visibleChange = (before: SettingsDocument, after: SettingsDocument, active: string | null) =>
  JSON.stringify(withoutClocks(payloadOf(before, active))) !==
  JSON.stringify(withoutClocks(payloadOf(after, active)));

// A null and a list are objects too, and neither is a payload.
const isPayload = (value: unknown): boolean =>
  !!value && typeof value === "object" && !Array.isArray(value);

function cloudOf(raw: unknown): CloudCopy | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<CloudCopy> | null;
    if (!parsed || typeof parsed.updatedAt !== "number" || !isPayload(parsed.settings))
      return undefined;
    return parsed as CloudCopy;
  } catch {
    return undefined;
  }
}

// A copy from a fixture build is never merged; one of an older schema is migrated before it is.
function remoteOf(cloud: CloudCopy | undefined): Remote {
  if (!cloud || cloud.settings[FIXTURE_TAG] === true || cloud.settings.__dsQaOverride === true)
    return undefined;
  const settings: Doc = { ...cloud.settings };
  const active =
    typeof settings[ACTIVE_PROFILE] === "string" ? (settings[ACTIVE_PROFILE] as string) : null;
  delete settings[ACTIVE_PROFILE];
  const older = Number(settings.schemaVersion ?? 0) < SCHEMA_VERSION;
  return { settings: older ? parseSettings(settings).document : settings, active };
}

function changedFields(before: Doc, after: Doc): Doc {
  const out: Doc = {};
  for (const key of Object.keys(after)) {
    if (!SYNC_CLOCKS.has(key) && JSON.stringify(after[key]) !== JSON.stringify(before[key]))
      out[key] = after[key];
  }
  return out;
}

// What a merge adopts goes into the active profile too, so its next apply does not roll it back.
function foldIntoActive(
  local: SettingsDocument,
  merged: SettingsDocument,
  now: number,
): SettingsDocument {
  const profiles = Array.isArray(merged.profiles) ? merged.profiles : [];
  const index = profiles.findIndex((p) => p && p.name === merged.activeProfileName);
  if (index < 0) return merged;
  const adopted = changedFields(takeSnapshot(local), takeSnapshot(merged));
  if (Object.keys(adopted).length === 0) return merged;
  const next = [...profiles];
  const profile = profiles[index];
  if (profile)
    next[index] = { ...profile, snapshot: { ...profile.snapshot, ...adopted }, updatedAt: now };
  return { ...merged, profiles: next };
}

// Scalars are adopted only between devices that run the same profile, or none.
function plan(local: SettingsDocument, remote: Remote, now: number) {
  const localActive = activeOf(local);
  if (!remote) return { merged: local, publish: local, publishActive: localActive, localActive };
  if (remote.active === localActive) {
    const merged = foldIntoActive(local, mergeSettings(local, remote.settings, { now }), now);
    return { merged, publish: merged, publishActive: localActive, localActive };
  }
  const merged = mergeSettings(local, remote.settings, { scalars: "keepLocal", now });
  const publish = mergeSettings(remote.settings, merged, { scalars: "keepLocal", now });
  return { merged, publish, publishActive: remote.active, localActive };
}

// A device with no shelf and no smart shelf is most likely a cold start's defaults.
const isReal = (doc: SettingsDocument) =>
  (doc.shelves?.length ?? 0) > 0 || (doc.smartShelves?.length ?? 0) > 0;

type Read = {
  cloud?: CloudCopy;
  earlier?: CloudCopy;
};
type Planned = ReturnType<typeof plan> & {
  local: SettingsDocument;
  remote: Remote;
  cloud?: CloudCopy;
  mergedJson: string;
  adopted: boolean;
};

function planFor(local: SettingsDocument | undefined, read: Read, now: number) {
  if (!local) return undefined;
  const remote = remoteOf(read.cloud ?? read.earlier);
  const p = plan(local, remote, now);
  if (!isReal(p.merged)) return undefined;
  const mergedJson = toldJson(p.merged);
  const adopted = mergedJson !== toldJson(local);
  const { cloud } = read;
  const planned: Planned = { ...p, local, remote, cloud, mergedJson, adopted };
  return planned;
}

// What a document says, every switch turned off among it.
const said = (doc: SettingsDocument) =>
  JSON.stringify(withoutClocks(payloadOf(doc, null), isEmpty));

// Whether the first copy is the newer and holds all of the other: merged either way, it stays as
// it is. Another active profile kept its own preferences, which no merge would bring.
export function holdsCopy(own: string, other: string, now: number): boolean {
  const [a, b] = [cloudOf(own), cloudOf(other)];
  const [mine, theirs] = [remoteOf(a), remoteOf(b)];
  if (!a || !b || !mine || !theirs) return false;
  if (b.updatedAt > a.updatedAt || mine.active !== theirs.active) return false;
  const [x, y] = [mine.settings, theirs.settings];
  const all = [mergeSettings(x, y, { now }), mergeSettings(y, x, { now })];
  return all.every((merged) => said(merged) === said(x));
}

// The user's own word on this device, off until given: on cleans, and off keeps the earlier copies
// for every device of the account.
const keepsLatest = (doc: Doc | undefined) => doc?.[KEEP_LATEST] === true;
const keepsAll = (doc: Doc | undefined) => doc?.[KEEP_LATEST] === false;

// The copy with whether a device keeps the earlier ones, which none sends of itself.
const copyOf = (doc: SettingsDocument, active: string | null, kept: boolean): Doc => ({
  ...payloadOf(doc, active),
  ...(kept && { [KEEP_LATEST]: false }),
});

function withoutGameLists(payload: Doc): Doc {
  const out: Doc = { ...payload };
  for (const field of GAME_LISTS) delete out[field];
  const tombstones = out.syncTombstones as Record<string, number> | undefined;
  if (tombstones)
    out.syncTombstones = Object.fromEntries(
      Object.entries(tombstones).filter(([id]) => !GAME_LIST_ENTRY.test(id)),
    );
  return out;
}

/** A choice the account's copy was not told of yet, or was. */
type Choice = "new" | "told";

const isChoice = (value: unknown): value is Choice => value === "new" || value === "told";

// The accounts the choice was made for, so another account of the device cleans nothing by it, and
// the copy hears of it even when the plugin starts again first.
function choiceBook(storage: StoragePort | undefined, log?: Logger) {
  const failed = (error: unknown) =>
    log?.warn("sync: a choice was not kept", { error: String(error) });
  async function read(): Promise<Record<string, Choice>> {
    const stored = await storage?.read(LATEST_KEY).catch(() => undefined);
    const entries = Object.entries(isPayload(stored) ? (stored as Doc) : {});
    return Object.fromEntries(
      entries.filter((entry): entry is [string, Choice] => isChoice(entry[1])),
    );
  }
  let held: Promise<Record<string, Choice>> | undefined;
  const all = () => (held ??= read());
  return {
    /** The account's; new when none was made for any, so the document alone tells it. */
    async of(key: string): Promise<Choice | undefined> {
      const choices = await all();
      return Object.keys(choices).length === 0 ? "new" : choices[key];
    },
    async set(key: string, choice: Choice | undefined): Promise<void> {
      const { [key]: _, ...others } = await all();
      const next = choice ? { ...others, [key]: choice } : others;
      held = Promise.resolve(next);
      await storage?.write(LATEST_KEY, next).catch(failed);
    },
  };
}

export function cloudSync(options: SyncOptions) {
  const { roaming, store, account, environment, log } = options;
  const ceiling = roaming?.ceiling ?? DEFAULT_CEILING;
  let stopped = false;
  let cancelDebounce: (() => void) | undefined;
  let cancelPull: (() => void) | undefined;
  let lastKnown: string | undefined;
  let wasEnabled = false;
  let earlierRead = false;
  let running: Promise<void> | undefined;
  let again = false;
  let tidied = false;
  let heard = false;
  let chosen: Choice | undefined;
  let choosing = Promise.resolve();
  const stops: (() => void)[] = [];
  const book = choiceBook(options.storage, log);
  const copies = syncCopies({
    roaming,
    inUse: SYNC_KEY,
    now: environment.clock.now,
    readable: (text) => cloudOf(text) !== undefined,
    holds: (own, earlier) => holdsCopy(own, earlier, environment.clock.now()),
    kept: (own) => keepsAll(cloudOf(own)?.settings),
    log,
  });

  // Empty where the place tells no account, and none while a switch settles.
  const accountNow = () =>
    account.round() === undefined ? undefined : (account.currentKey() ?? "");

  const enabled = (doc: SettingsDocument | undefined) => doc?.cloudSyncEnabled === true;
  const canSync = () =>
    !stopped &&
    !!roaming &&
    options.isActingCopy() &&
    !account.syncHeld() &&
    enabled(store.current());

  // Rejects when the account's storage was not read, which says nothing of what it holds.
  const readCloud = async () => cloudOf(await roaming?.read(SYNC_KEY));

  // The earlier line's copy is read once, as the remote, while this line's key holds nothing.
  async function remoteNow(): Promise<Read> {
    const cloud = await readCloud();
    if (cloud || earlierRead || !options.earlierCopy) return { cloud };
    const earlier = cloudOf(await options.earlierCopy());
    earlierRead = true;
    return { earlier };
  }

  // Undefined when a copy was not read: the pass ends there, so none is written over, and the next
  // one reads again.
  const readRemote = (): Promise<Read | undefined> =>
    remoteNow().catch((error) => {
      log?.debug("sync: the account's copy was not read", { error: String(error) });
      return undefined;
    });

  async function writeCloud(
    doc: SettingsDocument,
    active: string | null,
    kept: boolean,
  ): Promise<number | undefined> {
    if (!roaming) return undefined;
    const updatedAt = environment.clock.now();
    let settings = copyOf(doc, active, kept);
    let text = JSON.stringify({ updatedAt, settings });
    if (text.length > ceiling) {
      const lighter = withoutGameLists(settings);
      const lighterText = JSON.stringify({ updatedAt, settings: lighter });
      if (lighterText.length > ceiling) {
        log?.warn("sync: the copy is too large to sync", { characters: text.length, ceiling });
        options.notify?.("tooLarge");
        return undefined;
      }
      log?.warn("sync: the game lists are too large to sync", { characters: text.length, ceiling });
      options.notify?.("gameListsTooLarge");
      settings = lighter;
      text = lighterText;
    }
    try {
      await roaming.write(SYNC_KEY, text);
      const confirmed = await readCloud();
      return confirmed?.updatedAt === updatedAt ? updatedAt : undefined;
    } catch {
      return undefined;
    }
  }

  const wait = (ms: number) => new Promise<void>((resolve) => environment.timers.set(ms, resolve));

  async function patchOnce(patch: Doc, check: (doc: SettingsDocument) => boolean) {
    const doc = store.current();
    if (!doc) return false;
    await store.save({ ...doc, ...patch });
    await wait(VERIFY_WAIT_MS);
    const after = store.current();
    return !!after && check(after);
  }

  // A plain save can lose the patch to a concurrent one, so it is rebuilt and checked each time,
  // each try only while the pass may still run.
  async function patchVerified(
    patch: Doc,
    check: (doc: SettingsDocument) => boolean,
    still: () => boolean,
    tries = VERIFY_ATTEMPTS,
  ): Promise<boolean> {
    if (tries === 0 || !still()) return false;
    return (await patchOnce(patch, check)) || patchVerified(patch, check, still, tries - 1);
  }

  async function publish({ publish: doc, publishActive, cloud, remote }: Planned, kept: boolean) {
    const held = remote && copyOf(remote.settings, remote.active, keepsAll(remote.settings));
    if (cloud && JSON.stringify(copyOf(doc, publishActive, kept)) === JSON.stringify(held))
      return cloud.updatedAt;
    return writeCloud(doc, publishActive, kept);
  }

  async function adopt(planned: Planned) {
    if (!planned.adopted) return;
    // The adopting save notifies like any other; this keeps it from scheduling a push.
    lastKnown = planned.mergedJson;
    await store.save(planned.merged, { fromAnotherDevice: true });
    if (visibleChange(planned.local, planned.merged, planned.localActive))
      options.notify?.("applied");
  }

  async function recordSync(at: number, planned: Planned, still: () => boolean) {
    lastKnown = planned.mergedJson;
    account.markSynced();
    log?.debug("sync: the settings are in sync", { adopted: planned.adopted === true });
    if (planned.adopted || at !== planned.cloud?.updatedAt)
      await patchVerified(
        { cloudSyncLastSyncedAt: at },
        (doc) => doc.cloudSyncLastSyncedAt === at,
        still,
      );
  }

  const latestDoc = () => {
    const doc = store.current();
    return keepsLatest(doc) ? doc : undefined;
  };

  // The choice for the account in use. One made for another account of the device goes off here.
  async function choice(): Promise<Choice | undefined> {
    await choosing;
    const key = accountNow();
    const doc = latestDoc();
    if (key === undefined || !doc) return undefined;
    const made = await book.of(key);
    if (!made) await store.save({ ...doc, [KEEP_LATEST]: undefined });
    return made;
  }

  // With this line's copy in sync, the earlier ones it holds whole go where the user chose so on
  // this device, unless a device keeps them, and only while the pass may still run for its account.
  // Once an activation is enough: only an earlier version elsewhere writes one again.
  async function tidy(still: () => boolean) {
    if (tidied || !still() || !keepsLatest(store.current())) return;
    tidied = true;
    await copies.removeHeld();
  }

  // One device that keeps the earlier copies keeps them for all, whatever the active profiles: the
  // copy goes on saying so until the user turns the cleaning on, there or on another device.
  const keptBy = ({ merged, remote }: Planned, made: Choice | undefined) =>
    keepsAll(merged) || (keepsAll(remote?.settings) && made !== "new");

  async function told(made: Choice | undefined): Promise<void> {
    const key = accountNow();
    if (made === "new" && key !== undefined) await book.set(key, "told");
  }

  async function share(planned: Planned, still: () => boolean) {
    const made = await choice();
    const at = still() ? await publish(planned, keptBy(planned, made)) : undefined;
    if (!at || !still()) return;
    await told(made);
    await recordSync(at, planned, still);
    await tidy(() => made !== undefined && still());
  }

  // The merge is built from the shown document once the read answers and adopted before any other
  // wait, so no save made meanwhile is lost under it.
  async function merge(read: Read, still: () => boolean) {
    if (!still()) return;
    const planned = planFor(store.current(), read, environment.clock.now());
    if (!planned) return;
    await adopt(planned);
    await share(planned, still);
  }

  // Every effect waits until the pass knows it may still run for the account it began under.
  async function pass(): Promise<void> {
    const round = account.round();
    const still = () => round !== undefined && canSync() && account.round() === round;
    const read = still() ? await readRemote() : undefined;
    if (read) await merge(read, still);
  }

  // One pass at a time: the triggers that come while one runs make a single pass after it.
  async function passes(): Promise<void> {
    try {
      do {
        again = false;
        await pass();
      } while (again && !stopped);
    } finally {
      running = undefined;
    }
  }

  function runPass(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = passes();
    return running;
  }

  function schedulePush(doc: SettingsDocument): void {
    if (stopped || !roaming) return;
    if (toldJson(doc) === lastKnown) return;
    cancelDebounce?.();
    cancelDebounce = environment.timers.set(PUSH_DEBOUNCE_MS, () => {
      cancelDebounce = undefined;
      void runPass();
    });
  }

  function choose(made: Choice | undefined): void {
    const key = accountNow();
    if (key !== undefined) choosing = choosing.then(() => book.set(key, made));
  }

  // The user's word as it changes; no merge, profile or import brings it.
  function hearChoice(doc: SettingsDocument): void {
    const made = keepsLatest(doc) ? "new" : undefined;
    if (heard && made !== chosen) choose(made);
    heard = true;
    chosen = made;
  }

  function onChange(doc: SettingsDocument): void {
    const on = enabled(doc);
    if (on && !wasEnabled) {
      wasEnabled = true;
      void runPass();
      return;
    }
    wasEnabled = on;
    if (on) schedulePush(doc);
  }

  function pull(): void {
    cancelPull = environment.timers.set(PULL_INTERVAL_MS, () => {
      if (stopped) return;
      void runPass();
      pull();
    });
  }

  function hearWhileOn(listener: (doc: SettingsDocument) => void): void {
    if (!stopped) stops.push(store.subscribe(listener));
  }

  async function firstPass(): Promise<void> {
    await account.settled();
    // Heard from before the first pass, so a choice made during it counts.
    hearWhileOn(hearChoice);
    wasEnabled = !stopped && enabled(store.current());
    if (wasEnabled) await runPass();
    hearWhileOn(onChange);
  }

  function stop(): void {
    stopped = true;
    cancelDebounce?.();
    cancelPull?.();
    for (const each of stops.splice(0)) each();
  }

  return {
    /** The copies earlier versions left in the account, for the screen that cleans them. */
    copies: {
      available: copies.available,
      /** The earlier copies there are, to clean while this copy syncs; undefined when they cannot
       *  be read. */
      find: async (): Promise<CopiesFound | undefined> => (canSync() ? copies.find() : undefined),
    },
    start(): () => void {
      // A fixture build never touches the account's copy.
      if (options.fixtureBuild) return () => {};
      stops.push(account.onSyncResumed(() => void runPass()));
      if (options.gained) stops.push(options.gained(() => void runPass()));
      void firstPass();
      pull();
      return stop;
    },
  };
}

export type CloudSync = ReturnType<typeof cloudSync>;
