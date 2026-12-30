// The store's lists of the languages games come in, by kind of support: kept two weeks in the data
// cache and asked through the Library port in the background while the online features are on, a
// game once at a time whatever the number of shelves that read it.
import type { Cached, DataCache } from "@shelveslabs/data/cache";
import type { CacheGroup } from "../diagnostics/caches";
import type { AppLanguages, EnvironmentPort, LanguageLists, LibraryPort, Logger } from "../ports";
import { type Lists, packed, unpacked } from "./language-lists";

const DAY = 86_400_000;
const FRESH_FOR = 14 * DAY;
const SPACE = "languages";
// The games that came are told at once, then after a time that doubles while groups arrive.
const TELL_AFTER = 5_000;
const LONGEST_TELL = 60_000;
// A game no group brought is asked again after a time that doubles with each ask in a row.
const RETRY_AFTER = 60_000;
const LONGEST_RETRY = 60 * 60_000;
// Lists that lack a language of the place's summary are asked again once they are this old, and so
// are those kept of a game no group brings anymore.
const BEHIND_FOR = DAY;
// An asking no group came from for this long is given up.
const SILENT_FOR = 5 * 60_000;
// What the record holds, and what of it the lists fill: past that they last for the session.
const RECORD_BYTES = 1_048_576;
const FILLED_BYTES = 15 * 65_536;

/** The games a shelf's language conditions decide for, in the order to ask them. */
export interface Read {
  readonly unknown: readonly number[];
  readonly answered: readonly number[];
}

const texts = (value: unknown) => Array.isArray(value) && value.every((x) => typeof x === "string");

const areLists = (value: LanguageLists) =>
  typeof value.complete === "boolean" &&
  [value.interface, value.audio, value.subtitles].every(texts);

// Many games come in the same languages, so each text is read once.
function reader() {
  const read = new Map<string, Lists>();
  return (text: string): Lists | undefined => {
    const lists = read.get(text) ?? unpacked(text);
    if (lists) read.set(text, lists);
    return lists;
  };
}

// The first group is told at once, the next ones further and further apart, and what is left when
// the asking ends.
function gathered(tell: (ids: readonly number[]) => void, environment: EnvironmentPort) {
  let untold: number[] = [];
  let gap = 0;
  let cancel: (() => void) | undefined;
  const flush = () => {
    cancel?.();
    cancel = undefined;
    const ids = untold;
    untold = [];
    if (ids.length > 0) tell(ids);
  };
  const next = () => {
    if (untold.length === 0) gap = 0;
    flush();
    if (gap === 0) return;
    cancel = environment.timers.set(gap, next);
    gap = Math.min(gap * 2, LONGEST_TELL);
  };
  return {
    add(ids: readonly number[]) {
      untold.push(...ids);
      if (cancel || ids.length === 0) return;
      flush();
      gap = TELL_AFTER * 2;
      cancel = environment.timers.set(TELL_AFTER, next);
    },
    end() {
      gap = 0;
      flush();
    },
  };
}

// The games that were asked for and did not come, with how many times in a row.
function missedGames(now: () => number) {
  const missed = new Map<number, { readonly at: number; readonly times: number }>();
  return {
    add(ids: Iterable<number>) {
      for (const id of ids) missed.set(id, { at: now(), times: (missed.get(id)?.times ?? 0) + 1 });
    },
    delete: (id: number) => missed.delete(id),
    clear: () => missed.clear(),
    ids: () => [...missed.keys()],
    /** Whether the game was asked too lately to ask again. */
    lately(id: number, answered: boolean): boolean {
      const last = missed.get(id);
      if (!last) return false;
      const wait = Math.min(RETRY_AFTER * 2 ** (last.times - 1), LONGEST_RETRY);
      return now() - last.at < (answered ? BEHIND_FOR : wait);
    },
  };
}

// The time of the lists, unless the place gives one no answer to a request made now can have.
const timeOf = (at: number, now: number) => (now - at < DAY ? at : now);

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
  const read = reader();
  const space = o.cache.space<string>({
    name: SPACE,
    version: 1,
    freshFor: FRESH_FOR,
    maxBytes: RECORD_BYTES,
    validate: (value): value is string => typeof value === "string" && read(value) !== undefined,
  });
  const now = () => o.environment.clock.now();
  const asking = new Set<number>();
  const missed = missedGames(now);
  // The games the store answered in this session, by this clock, with the lists the record has no
  // room for.
  const answered = new Map<number, { readonly since: number; readonly lists?: string }>();
  const askings = new Set<AbortController>();
  let room: number | undefined;
  const heard = new Set<() => void>();
  const moved = new Set<() => void>();
  // The provider first, so a shelf that resolves again for the change reads the lists that came.
  const tell = (ids?: readonly number[]) => {
    o.tell(ids);
    for (const listener of [...moved]) listener();
  };
  const told = gathered(tell, o.environment);

  const changed = () => {
    for (const listener of [...heard]) listener();
  };
  // Complete lists with no language are the store's answer, whatever the summary says.
  const behind = (id: number, kept: Lists) => {
    const listed = new Set([...kept.interface, ...kept.audio, ...kept.subtitles]);
    if (kept.complete && listed.size === 0) return false;
    return (o.library?.languages?.of(id) ?? []).some((language) => !listed.has(language));
  };
  const listsOf = (id: number) => {
    const text = space.get(String(id))?.value ?? answered.get(id)?.lists;
    return text === undefined ? undefined : read(text);
  };
  const isBehind = (id: number) => {
    const lists = listsOf(id);
    return lists !== undefined && behind(id, lists);
  };
  const agedOf = (id: number, held: Cached<string>) =>
    held.stale || (now() - held.at >= BEHIND_FOR && isBehind(id));
  // An answer of this session counts from when it came, whatever the record made of it.
  const agedSince = (id: number, since: number) =>
    now() - since >= (isBehind(id) ? BEHIND_FOR : FRESH_FOR);
  const aged = (id: number) => {
    const answer = answered.get(id);
    if (answer) return agedSince(id, answer.since);
    const held = space.get(String(id));
    return !held || agedOf(id, held);
  };
  const due = (id: number) =>
    !asking.has(id) && !missed.lately(id, listsOf(id) !== undefined) && aged(id);
  const shortcuts = () =>
    new Set(
      (o.library?.apps() ?? []).filter((app) => app.kind === "shortcut").map((app) => app.appId),
    );

  const sizeOf = (id: number, kept: string) => JSON.stringify([String(id), now(), kept]).length;
  const roomLeft = () =>
    (o.library?.apps() ?? []).reduce((left, { appId }) => {
      const held = space.get(String(appId));
      return held ? left - sizeOf(appId, held.value) : left;
    }, FILLED_BYTES);

  // Whether the record takes the game's lists: it has them already, or room for them.
  function takes(id: number, kept: string): boolean {
    if (space.get(String(id))) return true;
    room ??= roomLeft();
    const size = sizeOf(id, kept);
    if (size > room) return false;
    room -= size;
    return true;
  }

  // Keeps the lists in the record or, without room there, for the session alone.
  function store(id: number, kept: string, at: number) {
    const since = now();
    if (!takes(id, kept)) return answered.set(id, { since, lists: kept });
    space.put([[String(id), kept]], timeOf(at, since));
    return answered.set(id, { since });
  }

  function keep(group: ReadonlyMap<number, LanguageLists>, left: Set<number>) {
    const whole = [...group].filter(([, lists]) => areLists(lists));
    for (const [id, lists] of whole) store(id, packed(lists), lists.at);
    const came = whole.map(([id]) => id);
    for (const id of came) {
      left.delete(id);
      asking.delete(id);
      missed.delete(id);
    }
    told.add(came);
    changed();
  }

  // The games are asked no more; with the last of them, every game that came is told.
  function release(ids: Iterable<number>) {
    for (const id of ids) asking.delete(id);
    if (asking.size === 0) told.end();
    changed();
  }

  // The games no group brought keep the lists held of them; without any they count as unanswered.
  // Neither when the asking was ended here.
  function settle(left: ReadonlySet<number>, asked: number, ended: boolean) {
    if (!ended) missed.add(left);
    release(left);
    o.log?.debug("online: the store listed languages", {
      games: asked - left.size,
      left: left.size,
    });
    void o.cache.expire();
  }

  // Asks and hears each group; settles with the call, once it is ended here, or once it went
  // silent, whatever the place does of the call.
  function call(
    ids: readonly number[],
    languages: AppLanguages,
    { signal }: AbortController,
    arrived: (group: ReadonlyMap<number, LanguageLists>) => void,
  ): Promise<void> {
    let cancel: (() => void) | undefined;
    const over = new Promise<void>((done) => {
      const listen = () => {
        cancel?.();
        cancel = o.environment.timers.set(SILENT_FOR, done);
      };
      const hear = (group: ReadonlyMap<number, LanguageLists>) => {
        listen();
        arrived(group);
      };
      listen();
      signal.addEventListener("abort", () => done(), { once: true });
      const asked = async () => languages.lists(ids, { arrived: hear, signal });
      asked().then(done, () => done());
    });
    return over.finally(() => cancel?.());
  }

  async function request(ids: readonly number[], languages: AppLanguages) {
    for (const id of ids) asking.add(id);
    changed();
    const left = new Set(ids);
    const controller = new AbortController();
    askings.add(controller);
    await call(ids, languages, controller, (group) => keep(group, left));
    askings.delete(controller);
    const ended = controller.signal.aborted;
    controller.abort();
    settle(left, ids.length, ended);
  }

  // The games to ask for: those with no answer, then those whose kept lists are outdated.
  function wanted({ unknown, answered: read }: Read): number[] {
    const skipped = shortcuts();
    const kept = read.filter((id) => listsOf(id) !== undefined);
    return [...new Set([...unknown, ...kept])].filter((id) => !skipped.has(id) && due(id));
  }

  async function ask(read: () => Read, languages: AppLanguages) {
    await space.ready();
    const ids = wanted(read());
    if (ids.length > 0) await request(ids, languages);
  }

  const stop = () => {
    for (const controller of askings) controller.abort();
  };

  const group: CacheGroup = {
    async size() {
      const measured = await o.cache.measure();
      return measured.ok ? (measured.value.spaces[SPACE] ?? 0) : 0;
    },
    async clear() {
      await o.cache.clear(SPACE);
      missed.clear();
      answered.clear();
      room = undefined;
      changed();
      tell();
    },
  };

  return {
    /** Reads the record, once. */
    ready: () => space.ready(),
    /** A game's lists, of any age: the record's, once it is read, or the session's. */
    lists: listsOf,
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
    unanswered: () => missed.ids().filter((id) => !listsOf(id)).length,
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
    /** The online features may have been switched: off, they end the asking under way. */
    switched() {
      if (!o.on()) stop();
    },
    /** Ends the asking under way. */
    stop,
  };
}

export type StoreLanguages = ReturnType<typeof storeLanguages>;
