// The store's lists of the languages games come in, by kind of support: kept two weeks in the data
// cache and asked through the Library port in the background while the online features are on, a
// game once at a time whatever the number of shelves that read it.
import type { Cached, DataCache } from "@shelveslabs/data/cache";
import type { CacheGroup } from "../diagnostics/caches";
import type { AppLanguages, EnvironmentPort, LanguageLists, LibraryPort, Logger } from "../ports";

const DAY = 86_400_000;
const FRESH_FOR = 14 * DAY;
const SPACE = "languages";
// While groups arrive, the games that came are told at most this often.
const TELL_EVERY = 5_000;
// A game whose group failed is asked again no sooner than this.
const RETRY_AFTER = 60_000;
// Lists that lack a language of the place's summary are asked again once they are this old.
const BEHIND_FOR = DAY;
// A game asked again that no group brought is answered by the lists kept of it, and asked no sooner
// than this: a store that lists nothing anymore and a network that failed look the same here.
const STANDS_FOR = DAY;

/** The lists as the record keeps them; the cache holds when the store gave them. */
type Kept = Omit<LanguageLists, "at">;

/** The games a shelf's language conditions decide for, in the order to ask them. */
export interface Read {
  readonly unknown: readonly number[];
  readonly answered: readonly number[];
}

const texts = (value: unknown) => Array.isArray(value) && value.every((x) => typeof x === "string");

function isKept(value: unknown): value is Kept {
  const kept = value as Partial<Kept> | null | undefined;
  return (
    typeof kept?.complete === "boolean" &&
    texts(kept.interface) &&
    texts(kept.audio) &&
    texts(kept.subtitles)
  );
}

const keptOf = ({ complete, interface: inInterface, audio, subtitles }: LanguageLists): Kept => ({
  complete,
  interface: inInterface,
  audio,
  subtitles,
});

// The first group is told at once, then at most one change every five seconds, and what is left
// when the asking ends.
function gathered(tell: (ids: readonly number[]) => void, environment: EnvironmentPort) {
  let untold: number[] = [];
  let last = Number.NEGATIVE_INFINITY;
  let cancel: (() => void) | undefined;
  const flush = () => {
    cancel?.();
    cancel = undefined;
    if (untold.length === 0) return;
    const ids = untold;
    untold = [];
    last = environment.clock.now();
    tell(ids);
  };
  return {
    add(ids: readonly number[]) {
      untold.push(...ids);
      const delay = last + TELL_EVERY - environment.clock.now();
      if (delay <= 0) flush();
      else cancel ??= environment.timers.set(delay, flush);
    },
    flush,
  };
}

export interface StoreLanguagesOptions {
  readonly cache: DataCache;
  readonly library?: LibraryPort;
  readonly environment: EnvironmentPort;
  /** Whether the online features are on. */
  readonly on: () => boolean;
  /** Hears the games whose lists changed, every game without ids. */
  readonly tell: (ids?: readonly number[]) => void;
  readonly log?: Logger;
}

export function storeLanguages(o: StoreLanguagesOptions) {
  const space = o.cache.space<Kept>({
    name: SPACE,
    version: 1,
    freshFor: FRESH_FOR,
    validate: isKept,
  });
  const now = () => o.environment.clock.now();
  const asking = new Set<number>();
  const failed = new Map<number, number>();
  const stood = new Map<number, number>();
  const heard = new Set<() => void>();
  const moved = new Set<() => void>();
  // The provider first, so a shelf that resolves again for the change reads the lists that came.
  const tell = (ids?: readonly number[]) => {
    o.tell(ids);
    for (const listener of [...moved]) listener();
  };
  const told = gathered(tell, o.environment);
  let ending = new AbortController();

  const changed = () => {
    for (const listener of [...heard]) listener();
  };
  // Complete lists with no language are the store's answer, whatever the summary says.
  const behind = (id: number, kept: Kept) => {
    const listed = new Set([...kept.interface, ...kept.audio, ...kept.subtitles]);
    if (kept.complete && listed.size === 0) return false;
    return (o.library?.languages?.of(id) ?? []).some((language) => !listed.has(language));
  };
  const outdated = (id: number, held: Cached<Kept>) =>
    held.stale || (now() - held.at >= BEHIND_FOR && behind(id, held.value));
  const within = (asked: ReadonlyMap<number, number>, id: number, time: number) =>
    now() - (asked.get(id) ?? Number.NEGATIVE_INFINITY) < time;
  const triedLately = (id: number) =>
    within(failed, id, RETRY_AFTER) || within(stood, id, STANDS_FOR);
  const due = (id: number) => {
    if (asking.has(id) || triedLately(id)) return false;
    const held = space.get(String(id));
    return !held || outdated(id, held);
  };
  const shortcuts = () =>
    new Set(
      (o.library?.apps() ?? []).filter((app) => app.kind === "shortcut").map((app) => app.appId),
    );

  // Keeps what a group brought and gives the games it named.
  const put = (group: ReadonlyMap<number, LanguageLists>) =>
    [...group].flatMap(([id, lists]) => {
      const kept = keptOf(lists);
      if (!isKept(kept)) return [];
      space.put([[String(id), kept]], lists.at);
      return [id];
    });

  const arrive = (id: number, left: Set<number>) => {
    left.delete(id);
    asking.delete(id);
    failed.delete(id);
    stood.delete(id);
  };

  function keep(group: ReadonlyMap<number, LanguageLists>, left: Set<number>) {
    const came = put(group);
    for (const id of came) arrive(id, left);
    told.add(came);
    changed();
    // Turned off while groups arrive: what came is kept, and the rest is not asked.
    if (!o.on()) ending.abort();
  }

  const fail = (ids: ReadonlySet<number>) => {
    for (const id of ids) (space.get(String(id)) ? stood : failed).set(id, now());
  };

  // The games no group brought keep what the record held of them; those it held nothing of count
  // as failed. Neither when the asking was ended here.
  function settle(left: ReadonlySet<number>, asked: number, ended: boolean) {
    for (const id of left) asking.delete(id);
    if (!ended) fail(left);
    told.flush();
    changed();
    o.log?.debug("online: the store listed languages", {
      games: asked - left.size,
      left: left.size,
    });
    void o.cache.expire();
  }

  async function request(ids: readonly number[], languages: AppLanguages) {
    for (const id of ids) asking.add(id);
    changed();
    const left = new Set(ids);
    if (ending.signal.aborted) ending = new AbortController();
    const options = {
      arrived: (group: ReadonlyMap<number, LanguageLists>) => keep(group, left),
      signal: ending.signal,
    };
    await languages.lists(ids, options).catch(() => {});
    settle(left, ids.length, options.signal.aborted);
  }

  // The games to ask for: those with no answer, then those whose kept lists are outdated.
  function wanted({ unknown, answered }: Read): number[] {
    const skipped = shortcuts();
    const aged = answered.filter((id) => space.get(String(id)) !== undefined);
    return [...new Set([...unknown, ...aged])].filter((id) => !skipped.has(id) && due(id));
  }

  async function ask(read: () => Read, languages: AppLanguages) {
    await space.ready();
    const ids = wanted(read());
    if (ids.length > 0) await request(ids, languages);
  }

  const group: CacheGroup = {
    async size() {
      const measured = await o.cache.measure();
      return measured.ok ? (measured.value.spaces[SPACE] ?? 0) : 0;
    },
    async clear() {
      await o.cache.clear(SPACE);
      failed.clear();
      stood.clear();
      changed();
      tell();
    },
  };

  return {
    /** Reads the record, once. */
    ready: () => space.ready(),
    /** A game's kept lists, of any age; none before the record is read. */
    lists: (appId: number): Kept | undefined => space.get(String(appId))?.value,
    /** Asks in the background for the lists of the games a shelf's conditions decide for: those
     *  with no answer, and those answered from kept lists that are outdated. A shortcut and a game
     *  being asked are left out. Nothing is asked, nor read, while the online features are off or
     *  where the place gives no languages. */
    ask(read: () => Read) {
      const languages = o.library?.languages;
      if (languages && o.on()) void ask(read, languages);
    },
    /** How many games are being asked for now. */
    pending: () => asking.size,
    /** How many games the store gave no lists for the last time they were asked. */
    unanswered: () => failed.size,
    /** Hears either number change. */
    subscribe(listener: () => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    /** Hears the kept lists change: as the games asked for arrive, and once cleared. */
    changes(listener: () => void) {
      moved.add(listener);
      return () => moved.delete(listener);
    },
    group,
    /** Ends the asking under way. */
    stop: () => ending.abort(),
  };
}

export type StoreLanguages = ReturnType<typeof storeLanguages>;
