// The recap of each year for the signed-in account: which editions a start generates, the
// archive they are kept in, generating one again and removing them. Only the copy that holds the
// history writes; every edition is generated once and drawn from the archive.
import type { HistoryProviderDescriptor } from "@deck-shelves/api";
import type { PeriodAnswer, PeriodAsk, ProviderResults } from "../broker/periods";
import type { ArchivedRecap, GameReference } from "../history/datasets";
import { localClock, localDay } from "../local-time";
import type { EnvironmentPort, LibraryPort, Logger, StoragePort } from "../ports";
import {
  cardShows,
  type Due,
  dueEditions,
  type EditionKind,
  madeKey,
  releaseDay,
} from "./calendar";
import {
  type ArchivedEdition,
  type Coverage,
  type DayRange,
  type Edition,
  type EditionMetric,
  isEdition,
} from "./edition";
import { type Generated, generateEdition, type Request, type Sources } from "./generate";
import { spanOf } from "./months";
import type { RuleSet } from "./personalities";
import { NOW } from "./present";
import { yearShelf } from "./shelf";
import { toldMarks } from "./told";

type Doc = Record<string, unknown>;

/** What this device generated, by account: removed with everything else at "Erase all". */
export const MADE_KEY = "rewind-made-v1";
/** The editions whose Home card was put away, by account. */
export const AWAY_KEY = "rewind-away-v1";

/** What the recap reads of the history. */
export interface RewindHistory {
  readonly ready: Promise<unknown>;
  years(): Promise<number[]>;
  games(): Promise<Readonly<Record<string, GameReference>>>;
  readonly archive: {
    account(): Promise<string | undefined>;
    list(): Promise<ArchivedRecap[]>;
    read(year: number): Promise<ArchivedRecap | undefined>;
    write(recap: ArchivedRecap): Promise<boolean>;
    remove(year: number): Promise<boolean>;
  };
  readonly providers: {
    allowed(): Promise<string[]>;
    keepAnswered(
      period: { from: number; to: number },
      answered: readonly ProviderResults[],
    ): Promise<number>;
  };
  removeArchive(): Promise<boolean>;
  readonly unassigned: { joined(listener: () => void): () => void };
}

export interface RewindOptions {
  readonly history: RewindHistory;
  readonly periods: {
    query(ask: PeriodAsk): Promise<PeriodAnswer>;
    providers(): readonly HistoryProviderDescriptor[];
  };
  readonly environment: EnvironmentPort;
  readonly library: LibraryPort;
  readonly document: () => Doc | undefined;
  /** Where this device notes the editions it generated; undefined in a build on fixture data. */
  readonly storage?: StoragePort;
  /** Whether this copy holds the history and may write. */
  readonly held: () => boolean;
  readonly rules?: RuleSet;
  readonly log?: Logger;
}

/** One edition as the Statistics tab lists it. */
export interface EditionEntry {
  readonly year: number;
  readonly kind: EditionKind;
  readonly revision: number;
  readonly period: DayRange;
  readonly coverage: Coverage;
  readonly seen: boolean;
  /** A final edition generated again keeps its first one beside it. */
  readonly original: boolean;
}

const entryOf = (doc: ArchivedEdition): EditionEntry => ({
  year: doc.year,
  kind: doc.edition.kind,
  revision: doc.revision,
  period: doc.edition.period,
  coverage: doc.edition.coverage,
  seen: doc.seen,
  original: doc.original !== undefined,
});

const keyOf = (entry: Pick<EditionEntry, "year" | "kind">) => `${entry.year}:${entry.kind}`;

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

interface Context {
  readonly o: RewindOptions;
  /** Whether this copy may write now. */
  readonly writes: () => boolean;
}

const zoneOfPlace = (env: EnvironmentPort) => localClock(env.clock);

const todayOf = (c: Context) => localDay(zoneOfPlace(c.o.environment), c.o.environment.clock.now());

const sourcesOf = ({ o }: Context): Sources => ({
  ask: (ask) => o.periods.query(ask),
  zone: zoneOfPlace(o.environment),
  providers: () => o.periods.providers(),
  allowed: () => o.history.providers.allowed(),
  library: o.library,
  document: o.document,
  games: () => o.history.games(),
  rules: o.rules,
});

const namesIn = (edition: Edition) => (m: EditionMetric) =>
  Array.isArray(m.value) &&
  m.value.some((e) => String((e as { entity?: unknown }).entity) in edition.games);

/** Whether the edition shows a game: one its cards name, or one played in its year. A recap with
 *  none is not offered anywhere. */
export function namesAGame(edition: Edition): boolean {
  const named = namesIn(edition);
  const played = (edition.now ?? []).filter((m) => m.id === NOW.played);
  return (
    edition.chapters.some((c) => c.cards.some((card) => card.metrics.some(named))) ||
    played.some(named)
  );
}

const offered = (doc: ArchivedEdition) => namesAGame(doc.edition);

async function editionsOf(c: Context): Promise<ArchivedEdition[]> {
  return (await c.o.history.archive.list()).flatMap((doc) => (isEdition(doc) ? [doc] : []));
}

async function readDoc(c: Context, year: number) {
  const doc = await c.o.history.archive.read(year);
  return isEdition(doc) ? doc : undefined;
}

type Made = Readonly<Record<string, readonly string[]>>;

async function allMade(c: Context): Promise<Made> {
  const kept = await c.o.storage?.read(MADE_KEY).catch(() => undefined);
  return typeof kept === "object" && kept !== null ? (kept as Made) : {};
}

async function madeOf(c: Context, account: string): Promise<string[]> {
  const kept = (await allMade(c))[account];
  return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
}

async function noteMade(c: Context, account: string, due: Due) {
  const made = await allMade(c);
  const next = { ...made, [account]: [...(await madeOf(c, account)), madeKey(due)] };
  await c.o.storage?.write(MADE_KEY, next).catch(() => {});
}

function requestFor(
  c: Context,
  due: Due,
  before: ArchivedEdition | undefined,
  again: boolean,
): Request {
  return {
    ...due,
    end: due.kind === "final" ? releaseDay(due.year) : todayOf(c),
    revision: (before?.revision ?? 0) + 1,
    at: c.o.environment.clock.now(),
    ...(again && before && { archived: before.edition }),
  };
}

// A final edition never changes on its own: generated again, its first one stays beside it.
const originalOf = (before: ArchivedEdition | undefined, again: boolean) =>
  again && before?.edition.kind === "final" ? (before.original ?? before.edition) : undefined;

function entryWith(
  edition: Edition,
  before: ArchivedEdition | undefined,
  again: boolean,
): ArchivedEdition {
  const original = originalOf(before, again);
  const seen = again && before?.seen === true;
  return {
    year: edition.year,
    revision: edition.revision,
    edition,
    seen,
    ...(original && { original }),
  };
}

// The summaries of a final edition's providers, so it outlives them.
async function keepSummaries(c: Context, { edition, answers }: Generated) {
  if (edition.kind !== "final" || answers.length === 0) return;
  await c.o.history.providers.keepAnswered(
    spanOf(zoneOfPlace(c.o.environment), edition.period),
    answers,
  );
}

async function produce(c: Context, due: Due, again: boolean): Promise<boolean> {
  const before = await readDoc(c, due.year);
  const generated = await generateEdition(sourcesOf(c), requestFor(c, due, before, again));
  if (!generated) return false;
  const ok = await c.o.history.archive.write(entryWith(generated.edition, before, again));
  if (!ok) return false;
  await keepSummaries(c, generated);
  c.o.log?.info("rewind: an edition was made", {
    year: due.year,
    kind: generated.edition.kind,
    again,
  });
  return true;
}

async function dueFor(c: Context, account: string): Promise<Due[]> {
  const { history } = c.o;
  const [years, held, made] = await Promise.all([
    history.years(),
    editionsOf(c),
    madeOf(c, account),
  ]);
  const kinds = held.map((e) => ({ year: e.year, kind: e.edition.kind }));
  return dueEditions({ today: todayOf(c), years, held: kinds, made });
}

async function generateDue(c: Context, account: string): Promise<number> {
  let count = 0;
  for (const due of await dueFor(c, account)) {
    if (!c.writes() || !(await produce(c, due, false))) continue;
    await noteMade(c, account, due);
    count += 1;
  }
  return count;
}

async function check(c: Context): Promise<number> {
  await Promise.all([c.o.history.ready, libraryLoaded(c.o.library)]);
  const account = await c.o.history.archive.account();
  return account && c.writes() ? generateDue(c, account) : 0;
}

async function again(c: Context, year: number): Promise<boolean> {
  const before = await readDoc(c, year);
  if (!before || !c.writes()) return false;
  return produce(c, { year, kind: before.edition.kind }, true);
}

// Once the earlier records join the account, every edition held counts them.
async function joined(c: Context) {
  const before = await editionsOf(c);
  await check(c);
  for (const e of before) await again(c, e.year);
}

// This year as if today were its release day, from the history now; none that shows no game.
async function preview(c: Context): Promise<Edition | undefined> {
  await Promise.all([c.o.history.ready, libraryLoaded(c.o.library)]);
  const today = todayOf(c);
  const year = Number(today.slice(0, 4));
  const at = c.o.environment.clock.now();
  const request: Request = { year, kind: "preview", end: today, revision: 1, at };
  const edition = (await generateEdition(sourcesOf(c), request))?.edition;
  return edition && namesAGame(edition) ? edition : undefined;
}

type Marks = ReturnType<typeof toldMarks>;

// The newest edition while it is unseen and its card is due and not put away; a shelf of its year
// takes the card's place.
async function highlighted(c: Context, away: Marks): Promise<EditionEntry | undefined> {
  const [newest] = (await editionsOf(c)).filter(offered);
  const doc = c.o.document();
  if (!newest || newest.seen || doc?.rewindSeasonalEntry === false || yearShelf(doc, newest.year))
    return undefined;
  const generated = localDay(zoneOfPlace(c.o.environment), newest.edition.generatedAt);
  if (!cardShows(todayOf(c), generated, newest.year)) return undefined;
  return (await away.has(keyOf(newest.edition))) ? undefined : entryOf(newest);
}

export function createRewind(o: RewindOptions) {
  const changed = listeners();
  const told = toldMarks(o.storage, () => o.history.archive.account());
  const away = toldMarks(o.storage, () => o.history.archive.account(), AWAY_KEY);
  let stopped = false;
  let previewed: Edition | undefined;
  const c: Context = { o, writes: () => !stopped && o.held() };
  let queue: Promise<unknown> = Promise.resolve();

  // One generation at a time, in call order; each change told once it is written.
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run, run).finally(changed.tell);
    queue = next.catch(() => undefined);
    return next;
  }

  const stopJoined = o.history.unassigned.joined(() => {
    serial(() => joined(c)).catch((error) =>
      o.log?.error("rewind: earlier records", { error: String(error) }),
    );
  });

  async function written(write: () => Promise<boolean>) {
    const ok = await write();
    changed.tell();
    return ok;
  }

  return {
    /** Generates the editions due now; how many were. */
    check: () => serial(() => check(c)),
    /** The editions held, newest first. */
    editions: async (): Promise<EditionEntry[]> =>
      (await editionsOf(c)).filter(offered).map(entryOf),
    /** The newest revision of a year's edition, or the first final one when asked. */
    async read(
      year: number,
      which: "newest" | "original" = "newest",
    ): Promise<Edition | undefined> {
      const doc = await readDoc(c, year);
      return which === "original" ? doc?.original : doc?.edition;
    },
    /** An edition of this year from the history now, through yesterday, kept in memory only:
     *  nothing is written, the edition held stays and nothing is told. */
    async preview(): Promise<Edition | undefined> {
      previewed = await preview(c);
      return previewed;
    },
    /** The last preview made. */
    previewed: () => previewed,
    /** Generates the edition again from its archive and the history left. */
    regenerate: (year: number) => serial(() => again(c, year)),
    async seen(year: number) {
      const doc = await readDoc(c, year);
      if (doc && !doc.seen && c.writes())
        await written(() => o.history.archive.write({ ...doc, seen: true }));
    },
    remove: (year: number) => written(() => o.history.archive.remove(year)),
    /** Every edition and revision of the account. */
    removeAll: () => written(() => o.history.removeArchive()),
    subscribe: changed.add,
    /** The local day now, in the place's time zone. */
    today: () => todayOf(c),
    /** Whether the user is yet to be told of this edition; marked told by the asking. */
    toldOnce: (entry: Pick<EditionEntry, "year" | "kind">) => told.first(keyOf(entry)),
    /** The edition the Home's card stands for, if any. */
    highlight: () => highlighted(c, away),
    /** Puts the Home's card away for this edition; a later one brings it back. */
    async putAway(entry: Pick<EditionEntry, "year" | "kind">) {
      await away.first(keyOf(entry));
      changed.tell();
    },
    /** At "Erase all": the editions this device generated, told and put away are forgotten with
     *  the archive. */
    async forget() {
      await Promise.all([
        o.storage?.remove(MADE_KEY).catch(() => {}),
        told.forget(),
        away.forget(),
      ]);
    },
    stop() {
      stopped = true;
      stopJoined();
    },
  };
}

export type Rewind = ReturnType<typeof createRewind>;
