// The history of how Deck Shelves is used, once per activation: where it lives, what is counted
// and when, the earlier line's records, the account each record belongs to, and what the user
// keeps or removes. Until it is open, what is counted waits.
import type { Clock, Data } from "@shelveslabs/data";
import { localDay, type Origin } from "@shelveslabs/data/history";
import type {
  HistoryProviderDescriptor,
  HistoryResult,
  HistorySpan,
  PeriodQuery,
} from "@deck-shelves/api";
import type { ProviderResults } from "../broker/periods";
import { EARLIER_DEVICE_HISTORY_KEY, MARKER_KEY } from "../earlier-line/records";
import type {
  AppEventsPort,
  BackendPort,
  EnvironmentPort,
  LibraryPort,
  Logger,
  StoragePort,
} from "../ports";
import { localClock } from "../local-time";
import type { Registry } from "../registry/registry";
import { HISTORY_KEY as SHELF_HISTORY_KEY } from "../usage/statistics";
import { USAGE_KEY, type UsageSource } from "../usage/usage";
import { SURPRISE_PREFIX } from "../visibility/home";
import { recapArchive } from "./archive";
import { type Collector, type HistoryAccount, historyCollector } from "./collector";
import { type HistoryPlace, openHistoryData } from "./data";
import {
  type ArchivedRecap,
  EARLIER,
  type ExternalSummary,
  GAMES,
  type GameReference,
  HISTORY_DATASETS,
  REWIND,
  SHELVES,
  USAGE,
} from "./datasets";
import {
  DECISION_KEY,
  earlierCopies,
  joinUnassigned,
  MIGRATED_KEY,
  migrateEarlier,
  UNASSIGNED,
} from "./earlier";
import { historyKeeping } from "./keeping";
import { type LaunchRecords, launchRecords } from "./launches";
import { type LibraryRecords, libraryRecords } from "./library";
import { answerPeriod, unknownResults } from "./metrics";
import { holdsAny } from "./reads";
import { type ShelfCounts, type ShelfOrigin, type ShelfRecords, shelfRecords } from "./shelves";
import type { HistorySample } from "./sample";
import { usageHistory } from "./usage";

export const NOTICE_KEY = "history-notice-v1";
export const YEAR_KEY = "history-year-v1:";
export const ORIGIN_KEY = "history-origin-v1";
export const PROVIDERS_KEY = "history-providers-v1";
const OWN_PREFIX = "deck-shelves";
/** Calls made before the history opened, kept to run once it is. */
const EARLY_MAX = 1_000;

type Doc = Record<string, unknown>;

export interface HeldEffect {
  current(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface HistoryOptions {
  readonly backend?: BackendPort;
  /** Undefined in a build on fixture data, which keeps nothing. */
  readonly storage?: StoragePort;
  readonly environment: EnvironmentPort;
  readonly library: LibraryPort;
  readonly appEvents?: AppEventsPort;
  readonly account: HistoryAccount;
  /** Settles once the account is settled. */
  readonly accountKnown: Promise<unknown>;
  /** Settles once the earlier line's records are copied. */
  readonly earlierCopied: Promise<unknown>;
  /** Whether this copy holds the `history` effect. */
  readonly held: HeldEffect;
  readonly enabled: () => boolean;
  readonly deviceId: () => string;
  /** Whether the data library keeps files in the data folder. */
  readonly filesOn: () => Promise<boolean>;
  readonly document: () => Doc | undefined;
  /** The games of a shelf's last result. */
  readonly games: (shelfId: string) => number | undefined;
  readonly inRecents: (appId: number) => boolean;
  /** The other plugins' history providers, by id and name. */
  readonly providers: () => readonly OtherProvider[];
  /** An invented year a simulator build writes once the account is known. */
  readonly sample?: HistorySample;
  readonly log?: Logger;
}

export interface OtherProvider {
  readonly id: string;
  readonly name: string;
  /** Each metric's schema version, by its id. */
  readonly versions?: Readonly<Record<string, number>>;
}

interface Parts {
  readonly data: Data;
  readonly place: HistoryPlace;
  readonly collector: Collector;
  readonly launches: LaunchRecords;
  readonly library: LibraryRecords;
  readonly shelves: ShelfRecords;
  readonly keeping: ReturnType<typeof historyKeeping>;
}

// A result worth keeping as a summary: one with a value.
const valued = (r: HistoryResult) => r.status === "known" || r.status === "partial";

const periodText = (period: HistorySpan) =>
  `${new Date(period.from).toISOString()}/${new Date(period.to).toISOString()}`;

function summariesOf(
  results: readonly HistoryResult[],
  period: HistorySpan,
  provider: OtherProvider | undefined,
  readAt: number,
): ExternalSummary[] {
  return results.filter(valued).map((r) => ({
    metric: r.id,
    period: periodText(period),
    coverage: r.covered,
    value: r.value,
    revision: r.revision,
    schemaVersion: provider?.versions?.[r.id] ?? 0,
    readAt,
  }));
}

const listOf = (value: unknown): Doc[] => (Array.isArray(value) ? (value as Doc[]) : []);

const read = (storage: StoragePort | undefined, key: string) =>
  storage ? storage.read(key).catch(() => undefined) : Promise.resolve(undefined);
const write = (storage: StoragePort | undefined, key: string, value: unknown) =>
  storage ? storage.write(key, value).catch(() => {}) : Promise.resolve();

function listeners() {
  const set = new Set<() => void>();
  return {
    add(listener: () => void) {
      set.add(listener);
      return () => void set.delete(listener);
    },
    tell() {
      for (const listener of [...set]) listener();
    },
  };
}

export function createHistory(o: HistoryOptions) {
  const clock = localClock(o.environment.clock);
  const changed = listeners();
  const noticed = listeners();
  const joined = listeners();
  const ranOffline = listeners();
  const yearsHeard = listeners();
  // The answers to period queries change with each write and removal.
  const wrote = listeners();
  let revision = 0;
  const touched = () => {
    revision += 1;
    wrote.tell();
  };
  const early: ((parts: Parts) => void)[] = [];
  let parts: Parts | undefined;
  let epoch = 1;
  let notice = false;
  const stops: (() => void)[] = [changed.add(touched)];
  const today = () => localDay(clock, clock.now());
  const counting = () => o.held.current() && o.enabled();
  const origin = (): Origin | undefined =>
    o.deviceId() ? { device: o.deviceId(), epoch } : undefined;

  function withParts(run: (parts: Parts) => void) {
    if (parts) run(parts);
    else if (early.length < EARLY_MAX) early.push(run);
  }

  const opened = open().then(
    (made) => {
      parts = made;
      for (const run of early.splice(0)) run(made);
      return made;
    },
    (error) => {
      o.log?.error("history: could not open", { error: String(error) });
      return undefined;
    },
  );

  async function open(): Promise<Parts> {
    const stored = Number(await read(o.storage, ORIGIN_KEY));
    epoch = Number.isInteger(stored) && stored > 0 ? stored : 1;
    const filesOn = o.backend ? await o.filesOn() : false;
    const { data, place } = await openHistoryData({ ...o, filesOn, clock: o.environment.clock });
    return assemble(data, place, clock);
  }

  function assemble(data: Data, place: HistoryPlace, clock: Clock): Parts {
    const collector = historyCollector({
      data,
      clock,
      timers: o.environment.timers,
      account: o.account,
      origin,
      counting,
      written: touched,
      log: o.log,
    });
    const library = libraryRecords({ data, collector, clock, library: o.library });
    const launches = launchRecords({
      data,
      collector,
      clock,
      appEvents: o.appEvents,
      device: o.environment.device,
      inRecents: o.inRecents,
      named: library.named,
      offlineChanged: ranOffline.tell,
      yearsChanged: yearsHeard.tell,
    });
    const shelves = shelfRecords({ data, collector, clock, document: o.document, games: o.games });
    return {
      data,
      place,
      collector,
      launches,
      library,
      shelves,
      keeping: historyKeeping({ data, clock, log: o.log }),
    };
  }

  // The earlier line's copy, once, after the library is read so the games keep their names.
  const migrated = (async () => {
    const made = await opened;
    await o.earlierCopied;
    if (!made || !o.storage || (await read(o.storage, MIGRATED_KEY)) !== undefined) return;
    await libraryLoaded(o.library);
    await migrate(made, o.storage);
  })().catch((error) => o.log?.error("history: earlier records", { error: String(error) }));

  async function migrate(made: Parts, storage: StoragePort) {
    const marker = (await read(storage, MARKER_KEY)) as { copied?: string[] } | undefined;
    const keys = {
      usage: USAGE_KEY,
      shelves: SHELF_HISTORY_KEY,
      device: EARLIER_DEVICE_HISTORY_KEY,
    };
    const copies = await earlierCopies(storage, keys, marker?.copied ?? []);
    const at = clock.now();
    const writer = origin() ?? { device: "earlier", epoch: 0 };
    const input = {
      copies,
      origin: { ...writer, epoch: 0 },
      at,
      day: today(),
      apps: o.library.apps(),
    };
    if (await migrateEarlier(made.data, input)) await write(storage, MIGRATED_KEY, { at });
    else
      o.log?.warn(
        "history: the earlier records did not read back equal; they are kept for the next start",
      );
  }

  const sampled = (async () => {
    if (!o.sample) return;
    await o.accountKnown;
    const made = await opened;
    const account = made?.collector.account();
    if (!made || !account) return;
    await libraryLoaded(o.library);
    const shelves = [...listOf(o.document()?.shelves), ...listOf(o.document()?.smartShelves)];
    const ids = shelves.map((s) => String(s.id));
    await o.sample({ data: made.data, account, clock, apps: o.library.apps(), shelves: ids });
  })().catch((error) => o.log?.error("history: the sample year", { error: String(error) }));

  const ready = Promise.all([o.accountKnown, migrated, sampled]);
  let isReady = false;
  void ready.then(() => {
    isReady = true;
  });

  // What the screens and the checks read again: after the account settles or switches, and when
  // this copy comes to count.
  async function reload() {
    const made = await opened;
    if (!made) return;
    await Promise.all([made.launches.reload(), made.library.reload()]);
    made.shelves.reload();
    await newYear(made);
    made.library.read();
    changed.tell();
  }

  async function newYear(made: Parts) {
    const account = made.collector.account();
    if (account && counting()) await yearOnce(made.keeping, account);
  }

  async function yearOnce(keeping: Parts["keeping"], account: string) {
    const key = `${YEAR_KEY}${account}`;
    const year = Number(today().slice(0, 4));
    if (Number(await read(o.storage, key)) >= year) return;
    if (await keeping.newYear(account)) await write(o.storage, key, year);
  }

  let lastKey = o.account.current();
  stops.push(
    o.account.subscribe(() => {
      const key = o.account.current();
      if (key === lastKey || key === undefined) return;
      lastKey = key;
      void reload();
    }),
    o.held.subscribe(() => {
      if (o.held.current()) void reload();
      else void parts?.collector.flush();
    }),
    o.library.subscribe(() => withParts(dailyRead)),
    o.appEvents?.subscribe((event) => {
      if (event.kind === "stop") withParts((p) => p.library.stopped());
    }) ?? (() => {}),
  );
  void ready.then(reload);

  function dailyRead(made: Parts) {
    made.library.read();
    const account = made.collector.account();
    if (made.place === "storage" && account && counting()) void made.keeping.compact(account);
  }

  void read(o.storage, NOTICE_KEY).then((seen) => {
    notice = o.storage !== undefined && seen === undefined;
    noticed.tell();
  });

  async function settledAccount(): Promise<[Parts, string] | undefined> {
    await ready;
    const made = await opened;
    const account = made?.collector.account();
    return made && account ? [made, account] : undefined;
  }

  async function removing(run: (made: Parts, account: string) => Promise<boolean>) {
    const found = await settledAccount();
    if (!found) return false;
    await found[0].collector.flush();
    const ok = await run(...found);
    changed.tell();
    return ok;
  }

  async function answer(query: PeriodQuery): Promise<HistoryResult[]> {
    const found = await settledAccount();
    await found?.[0].collector.flush();
    const at = clock.now();
    if (!found) return unknownResults(query.metrics, { revision: String(revision), at });
    const [made, account] = found;
    const revisionText = String(revision);
    return answerPeriod({
      data: made.data,
      account,
      query,
      revision: revisionText,
      at,
      local: clock,
    });
  }

  async function allowedProviders(): Promise<string[]> {
    const kept = await read(o.storage, PROVIDERS_KEY);
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : [];
  }

  async function keepAll(provider: string, summaries: readonly ExternalSummary[]) {
    if (summaries.length === 0) return 0;
    const kept = await removing((made, a) => made.keeping.keepSummaries(a, provider, summaries));
    return kept ? summaries.length : 0;
  }

  // The answers of the allowed providers among these, kept as summaries; how many were kept.
  async function keepAnswered(period: HistorySpan, answered: readonly ProviderResults[]) {
    const others = o.providers();
    const allowed = new Set(await allowedProviders());
    const at = clock.now();
    const kept = await Promise.all(
      answered
        .filter((p) => allowed.has(p.provider))
        .map((p) =>
          keepAll(
            p.provider,
            summariesOf(
              p.results,
              period,
              others.find((x) => x.id === p.provider),
              at,
            ),
          ),
        ),
    );
    return kept.reduce((a, b) => a + b, 0);
  }

  async function onAccount<T>(run: (made: Parts, account: string) => Promise<T>, none: T) {
    const found = await settledAccount();
    return found ? run(...found) : none;
  }

  async function gameNames(made: Parts, account: string) {
    const read = await made.data.readDocument(GAMES, { account });
    return read.ok ? (read.value?.value.apps ?? {}) : {};
  }

  const usage: UsageSource = {
    async read() {
      const made = await opened;
      return made ? source(made).read() : undefined;
    },
    async cached() {
      const made = await opened;
      return made ? source(made).cached?.() : undefined;
    },
    counted: (bucket, key, at) => withParts((p) => source(p).counted(bucket, key, at)),
    subscribe: changed.add,
    flush: () => void parts?.collector.flush(),
    clear: async () => void (await removing((made, a) => made.keeping.removeAll(a))),
  };

  function source(made: Parts) {
    return usageHistory({
      data: made.data,
      collector: made.collector,
      known: o.accountKnown,
      ready,
      cache: made.place === "files" ? o.storage : undefined,
      today,
      changes: changed.add,
      clear: usage.clear,
    });
  }

  function ended(made: Parts): Promise<void> {
    made.launches.stop();
    return made.collector.close();
  }

  async function unassignedPending(made: Parts) {
    if ((await read(o.storage, DECISION_KEY)) !== undefined) return false;
    if (await holdsAny(made.data, USAGE, UNASSIGNED)) return true;
    const months = await made.data.listDocuments(SHELVES, { account: UNASSIGNED });
    return months.ok && months.value.length > 0;
  }

  return {
    ready,
    usage,
    place: async () => (await opened)?.place,
    /** A launch from one of the plugin's cards; Surprise Me's row counts apart from the shelves. */
    cardLaunched(appId: number, shelfId?: string) {
      const surprise = shelfId?.startsWith(SURPRISE_PREFIX) === true;
      const shelf = surprise ? undefined : shelfId;
      withParts((p) => p.launches.cardLaunched(appId, shelf, surprise));
    },
    searched: (appId: number) => withParts((p) => p.launches.searched(appId)),
    /** The apps this account's history saw run without a network. */
    offline: {
      has: (appId: number) => parts?.launches.offline().has(appId) === true,
      subscribe: ranOffline.add,
    },
    /** The years this account's history saw each app launched in. */
    playedYears: {
      of: (appId: number) => parts?.launches.years(appId),
      subscribe: yearsHeard.add,
    },
    /** A change of the shelves that was saved, and where it came from. */
    shelvesChanged(before: Doc | undefined, after: Doc | undefined, origin: ShelfOrigin) {
      withParts((p) => p.shelves.committed(before, after, origin));
    },
    homeDrawn: () => withParts((p) => p.shelves.snapshot()),
    /** The shelves' days kept so far; none until the account and the earlier records are in, so
     *  the statistics never wait on them. */
    async shelfDays(): Promise<ShelfCounts[]> {
      if (!isReady) return [];
      const found = await settledAccount();
      return found ? found[0].shelves.days(found[1]) : [];
    },
    unassigned: {
      async pending() {
        const made = await opened;
        await ready;
        return made ? unassignedPending(made) : false;
      },
      async join() {
        const done = await removing((made, account) => joinUnassigned(made.data, account));
        if (done) await write(o.storage, DECISION_KEY, { decision: "joined", at: clock.now() });
        if (done) joined.tell();
        return done;
      },
      /** Hears each time the earlier records join the account. */
      joined: joined.add,
      async decline() {
        await write(o.storage, DECISION_KEY, { decision: "declined", at: clock.now() });
        changed.tell();
      },
    },
    /** What Deck Shelves' own history provider answers. */
    periods: { answer, subscribe: wrote.add },
    providers: {
      list: o.providers,
      allowed: allowedProviders,
      async allow(id: string, on: boolean) {
        const now = (await allowedProviders()).filter((kept) => kept !== id);
        await write(o.storage, PROVIDERS_KEY, on ? [...now, id] : now);
        if (!on) await removing((made, account) => made.keeping.forgetProvider([account], id));
        changed.tell();
      },
      /** Keeps a summary only from a provider the user allowed. */
      async keep(provider: string, summary: ExternalSummary) {
        if (!(await allowedProviders()).includes(provider)) return false;
        return (await keepAll(provider, [summary])) > 0;
      },
      /** Keeps what the allowed providers among these answered for the period. */
      keepAnswered,
    },
    /** The recap's editions of the settled account. */
    archive: {
      account: () => onAccount(async (_, account) => account, undefined),
      list: () => onAccount((made, a) => recapArchive(made.data).list(a), [] as ArchivedRecap[]),
      read: (year: number) =>
        onAccount((made, a) => recapArchive(made.data).read(a, year), undefined),
      write: (recap: ArchivedRecap) =>
        onAccount((made, a) => recapArchive(made.data).write(a, recap), false),
      remove: (year: number) =>
        onAccount((made, a) => recapArchive(made.data).remove(a, year), false),
    },
    /** The name the history kept of each app it recorded, by app id. */
    games: (): Promise<Readonly<Record<string, GameReference>>> => onAccount(gameNames, {}),
    removeAll: () => removing((made, account) => made.keeping.removeAll(account)),
    removeYear: (year: number) =>
      removing((made, account) => made.keeping.removeYear(account, year)),
    removeArchive: () => removing((made, account) => made.keeping.removeArchive(account)),
    async years(): Promise<number[]> {
      const found = await settledAccount();
      return found ? found[0].keeping.years(found[1]) : [];
    },
    notice: {
      pending: () => notice,
      seen() {
        if (!notice) return;
        notice = false;
        void write(o.storage, NOTICE_KEY, true);
        noticed.tell();
      },
      subscribe: noticed.add,
    },
    /** After an import or a restore, this device writes as a new epoch so nothing counts twice. */
    async restarted() {
      epoch += 1;
      await write(o.storage, ORIGIN_KEY, epoch);
      await reload();
    },
    /** At reset all: every account's history, the archive and the earlier line's copy apart. */
    async forget() {
      const made = await opened;
      if (!made) return;
      await made.collector.flush();
      const datasets = HISTORY_DATASETS.filter((d) => d !== REWIND && d !== EARLIER).map(
        (d) => d.id,
      );
      await made.data.reset({ withoutRestorePoint: true, datasets });
      changed.tell();
    },
    /** Before erase all: what waits is written first, and a history outside the data folder goes
     *  here, since the backend's erase reaches only that folder. */
    async erase() {
      const made = await opened;
      if (!made) return;
      await made.collector.flush();
      if (made.place !== "files") await made.data.reset({ withoutRestorePoint: true });
      changed.tell();
    },
    subscribe: changed.add,
    /** Stops hearing the place and writes what waits, both in this turn once the history is
     *  open. */
    close(): Promise<void> {
      for (const stop of stops.splice(0)) stop();
      return parts ? ended(parts) : opened.then((made) => made && ended(made));
    },
  };
}

export type History = ReturnType<typeof createHistory>;

/** The history providers other plugins registered, which the user may allow to keep summaries. */
export function otherHistoryProviders(registry: Registry): OtherProvider[] {
  return registry
    .list<HistoryProviderDescriptor>("historyProvider")
    .filter((p) => !p.id.startsWith(OWN_PREFIX))
    .map((p) => ({ id: p.id, name: p.displayName, versions: versionsOf(p) }));
}

const versionsOf = (p: HistoryProviderDescriptor) =>
  Object.fromEntries(
    (Array.isArray(p.metrics) ? p.metrics : []).map((m) => [m.id, m.schemaVersion]),
  );

function libraryLoaded(library: LibraryPort): Promise<void> {
  if (library.loaded) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = library.subscribe(() => {
      if (!library.loaded) return;
      stop();
      resolve();
    });
  });
}
