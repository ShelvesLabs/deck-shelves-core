// One copy of the settings in the account's roaming storage, merged with each device's own per
// entity. Each device keeps its own active profile and the fields local to it, and nothing that
// names an account leaves the device.
import type { EnvironmentPort, Logger, RoamingStoragePort } from "../ports";
import { takeSnapshot } from "../profiles/profiles";
import { fieldsOf, parseSettings, SCHEMA_VERSION, type SettingsDocument } from "../settings/model";
import { FIXTURE_TAG, type SaveOptions } from "../settings/store";
import { GAME_LIST_ENTRY, mergeSettings } from "./merge";

export const SYNC_KEY = "deck-shelves-core-sync-v1";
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
  syncHeld(): boolean;
  markSynced(): void;
  onSyncResumed(listener: () => void): () => void;
}

export interface SyncOptions {
  readonly roaming?: RoamingStoragePort;
  readonly store: SyncStore;
  readonly account: SyncAccount;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  readonly isActingCopy: () => boolean;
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

const payloadJson = (doc: SettingsDocument, active: string | null) =>
  JSON.stringify(payloadOf(doc, active));

// False and empty values read as an absent field.
function isEmpty(value: unknown): boolean {
  if (value === false) return true;
  if (Array.isArray(value)) return value.every((x) => x === false);
  return !!value && typeof value === "object" && Object.keys(value).length === 0;
}

function withoutClocks(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutClocks);
  if (!value || typeof value !== "object") return value;
  const out: Doc = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Doc)[key];
    if (!CLOCKS.has(key) && !isEmpty(v)) out[key] = withoutClocks(v);
  }
  return out;
}

// Clocks and key order move on every merge; only a change the user can see is worth telling.
const visibleChange = (before: SettingsDocument, after: SettingsDocument, active: string | null) =>
  JSON.stringify(withoutClocks(payloadOf(before, active))) !==
  JSON.stringify(withoutClocks(payloadOf(after, active)));

function cloudOf(raw: unknown): CloudCopy | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<CloudCopy> | null;
    if (!parsed || typeof parsed.updatedAt !== "number" || typeof parsed.settings !== "object")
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

export function cloudSync(options: SyncOptions) {
  const { roaming, store, account, environment, log } = options;
  const ceiling = roaming?.ceiling ?? DEFAULT_CEILING;
  let stopped = false;
  let cancelDebounce: (() => void) | undefined;
  let cancelPull: (() => void) | undefined;
  let lastKnown: string | undefined;
  let wasEnabled = false;
  let earlierRead = false;
  const stops: (() => void)[] = [];

  const enabled = (doc: SettingsDocument | undefined) => doc?.cloudSyncEnabled === true;
  const canSync = () => !stopped && !!roaming && options.isActingCopy() && !account.syncHeld();

  async function readCloud(): Promise<CloudCopy | undefined> {
    try {
      return cloudOf(await roaming?.read(SYNC_KEY));
    } catch {
      return undefined;
    }
  }

  // The earlier line's copy is read once, as the remote, while this line's key holds nothing.
  async function readRemote(): Promise<{ cloud?: CloudCopy; earlier?: CloudCopy }> {
    const cloud = await readCloud();
    if (cloud || earlierRead || !options.earlierCopy) return { cloud };
    earlierRead = true;
    try {
      return { earlier: cloudOf(await options.earlierCopy()) };
    } catch {
      return {};
    }
  }

  async function writeCloud(
    doc: SettingsDocument,
    active: string | null,
  ): Promise<number | undefined> {
    if (!roaming) return undefined;
    const updatedAt = environment.clock.now();
    let settings = payloadOf(doc, active);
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

  // A plain save can lose the patch to a concurrent one, so it is rebuilt and checked each time.
  async function patchVerified(
    patch: Doc,
    check: (doc: SettingsDocument) => boolean,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < VERIFY_ATTEMPTS; attempt += 1) {
      const doc = store.current();
      if (!doc) return false;
      await store.save({ ...doc, ...patch });
      await wait(VERIFY_WAIT_MS);
      const after = store.current();
      if (after && check(after)) return true;
    }
    return false;
  }

  async function publish(
    doc: SettingsDocument,
    active: string | null,
    cloud: CloudCopy | undefined,
    remote: Remote,
  ) {
    if (cloud && remote && payloadJson(doc, active) === payloadJson(remote.settings, remote.active))
      return cloud.updatedAt;
    return writeCloud(doc, active);
  }

  async function pass(local: SettingsDocument): Promise<void> {
    if (!canSync()) return;
    const { cloud, earlier } = await readRemote();
    if (stopped) return;
    const remote = remoteOf(cloud ?? earlier);
    const now = environment.clock.now();
    const p = plan(local, remote, now);
    if (!isReal(p.merged)) return;
    const mergedJson = payloadJson(p.merged, p.localActive);
    const adopted = mergedJson !== payloadJson(local, p.localActive);
    if (adopted) {
      // The adopting save notifies like any other; this keeps it from scheduling a push.
      lastKnown = mergedJson;
      await store.save(p.merged, { fromAnotherDevice: true });
      if (visibleChange(local, p.merged, p.localActive)) options.notify?.("applied");
    }
    const at = await publish(p.publish, p.publishActive, cloud, remote);
    if (!at || stopped) return;
    lastKnown = mergedJson;
    account.markSynced();
    if (adopted || at !== cloud?.updatedAt)
      await patchVerified({ cloudSyncLastSyncedAt: at }, (doc) => doc.cloudSyncLastSyncedAt === at);
  }

  function schedulePush(doc: SettingsDocument): void {
    if (stopped || !roaming) return;
    if (payloadJson(doc, activeOf(doc)) === lastKnown) return;
    cancelDebounce?.();
    cancelDebounce = environment.timers.set(PUSH_DEBOUNCE_MS, () => {
      cancelDebounce = undefined;
      void pass(doc);
    });
  }

  function onChange(doc: SettingsDocument): void {
    const on = enabled(doc);
    if (on && !wasEnabled) {
      wasEnabled = true;
      void pass(doc);
      return;
    }
    wasEnabled = on;
    if (on) schedulePush(doc);
  }

  function pull(): void {
    cancelPull = environment.timers.set(PULL_INTERVAL_MS, () => {
      if (stopped) return;
      const live = store.current();
      if (live && enabled(live)) void pass(live);
      pull();
    });
  }

  return {
    start(): () => void {
      // A fixture build never touches the account's copy.
      if (options.fixtureBuild) return () => {};
      stops.push(
        account.onSyncResumed(() => {
          const live = store.current();
          if (live && enabled(live)) void pass(live);
        }),
      );
      void (async () => {
        await account.settled();
        if (stopped) return;
        const local = store.current();
        if (local && enabled(local)) {
          wasEnabled = true;
          await pass(local);
        }
        if (stopped) return;
        stops.push(store.subscribe(onChange));
      })();
      pull();
      return () => {
        stopped = true;
        cancelDebounce?.();
        cancelPull?.();
        for (const stop of stops.splice(0)) stop();
      };
    },
  };
}

export type CloudSync = ReturnType<typeof cloudSync>;
