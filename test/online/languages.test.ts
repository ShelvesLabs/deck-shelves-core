// The languages of games: the place's summary, the store's lists kept in the record, and the asks
// for them, through an activation.
import type { Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { createOnline } from "../../src/online/online";
import type { LibraryApp, LibraryList } from "../../src/ports";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import type { CanonicalShelf } from "../../src/shelves/canonical";
import { manualEnvironment, type MemoryStorage, memoryStorage } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLanguages, type LanguageWorld, listed } from "../support/languages";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.parse("2026-10-15T15:00:00Z");
const ON = { onlineFeaturesEnabled: true };
const OFF = { onlineFeaturesEnabled: false };
const SPOKEN = ["en", "pt-BR"];
const kinds = (options: Doc) => ({
  filter: "gameLanguage",
  options: { language: "pt-BR", ...options },
});
const SOME = kinds({ interface: true, subtitles: true, audio: true });
const DUBBED = kinds({ audio: true });
const SUBTITLED = kinds({ subtitles: true });
const not = (condition: Doc) => ({ ...condition, negate: true });
const filterBy = (condition: Doc) => ({ type: "filter", filter: { condition } });
const game = (appId: number, more: Partial<LibraryApp> = {}): LibraryApp => ({
  appId,
  name: `Game ${String(appId).padStart(2, "0")}`,
  kind: "game",
  ...more,
});
const games = (...ids: number[]) => ids.map((id) => game(id));
const spoken = (...ids: number[]) => Object.fromEntries(ids.map((id) => [id, SPOKEN]));

interface World extends LanguageWorld {
  readonly apps: LibraryApp[];
  readonly doc?: Doc;
  readonly storage?: MemoryStorage;
  readonly at?: number;
  readonly collections?: LibraryList[];
  readonly shelves?: Doc[];
}

function documentOf(first: Doc) {
  let doc = first;
  const listeners = new Set<() => void>();
  return {
    current: () => doc as never,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: Doc) {
      doc = { ...doc, ...next };
      for (const listener of [...listeners]) listener();
    },
  };
}

function start(world: World) {
  const env = manualEnvironment(world.at ?? NOW);
  const storage = world.storage ?? memoryStorage();
  const languages = fakeLanguages(env, world);
  const library = fakeLibrary(world.apps, {
    languages: languages.port,
    collections: world.collections,
  });
  const shelves = world.shelves ?? [];
  const document = documentOf({ ...migrate(defaultSettings()), ...ON, ...world.doc, shelves });
  const online = createOnline({ storage, library, environment: env, document: document.current });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    document,
    storage,
    onlineData: online,
    journal: { records: [], next: 1 },
  });
  const resolved: string[] = [];
  const { resolve } = core.shelves;
  // The live shelves call the activation's resolver, so counting its calls counts resolutions.
  Object.assign(core.shelves, {
    resolve(shelf: CanonicalShelf, o: object) {
      resolved.push(shelf.id);
      return resolve(shelf, o);
    },
  });
  const ids = async (source: Doc) =>
    (await settled(env, core.shelves.resolveShelf({ id: "s", title: "S", limit: 50, source }))).ids;
  const shown: Record<string, Result | undefined> = {};
  return {
    env,
    storage,
    languages,
    online,
    core,
    document,
    ids,
    by: (condition: Doc) => ids(filterBy(condition)),
    show: (id: string) =>
      core.live.subscribe(id, (result) => Object.assign(shown, { [id]: result })),
    drawn: (id: string) => shown[id]?.ids,
    times: (id: string) => resolved.filter((shelf) => shelf === id).length,
    async end() {
      await core.teardown();
      await online.end();
    },
  };
}

const shelf = (id: string, condition: Doc) => ({
  id,
  name: id,
  enabled: true,
  limit: 50,
  source: filterBy(condition),
});

// An earlier session that asks the store for its games' lists and writes them.
async function kept(storage: MemoryStorage, world: Omit<World, "storage">) {
  const earlier = start({ at: NOW - HOUR, ...world, storage });
  await earlier.by(DUBBED);
  await earlier.env.advance(1_000);
  await earlier.end();
  return earlier.languages.asked;
}

describe("the languages of games", () => {
  const APPS = [...games(1, 2, 3), game(4, { kind: "shortcut" })];
  const summaries = { ...spoken(1, 3, 4), 2: ["en"] };
  const store = { 1: listed(SPOKEN, ["en"]), 3: listed(SPOKEN, SPOKEN) };

  it("answer some support from the summary and a kind from the record alone, asking nothing while off", async () => {
    const storage = memoryStorage();
    expect(await kept(storage, { apps: games(3), summaries, store })).toEqual([[3]]);
    const p = start({ apps: APPS, summaries, store, storage, doc: OFF });
    expect(await p.by(SOME)).toEqual([1, 3, 4]);
    expect(await p.by(not(SOME))).toEqual([2]);
    expect(await p.by(DUBBED)).toEqual([3]);
    expect(await p.by(not(DUBBED))).toEqual([2]);
    await p.env.advance(5_000);
    expect(p.languages.asked).toEqual([]);
    await p.end();
  });

  it("ask, while on, only the games not known, never a shortcut, and answer as the lists arrive", async () => {
    const storage = memoryStorage();
    await kept(storage, { apps: games(3), summaries, store });
    const p = start({ apps: APPS, summaries, store, storage });
    expect(await p.by(SOME)).toEqual([1, 3, 4]);
    expect(p.languages.asked).toEqual([]);
    expect(await p.by(DUBBED)).toEqual([3]);
    expect(p.languages.asked).toEqual([[1]]);
    expect(p.online.languages.pending()).toBe(1);
    await p.env.advance(1_000);
    expect(p.online.languages.pending()).toBe(0);
    expect(await p.by(DUBBED)).toEqual([3]);
    expect(await p.by(not(DUBBED))).toEqual([1, 2]);
    expect(p.languages.asked).toEqual([[1]]);
    await p.end();
  });

  it("ask the games a shelf drew first, then the others in its order", async () => {
    const collections = [{ id: "c1", name: "Picked", appIds: [5] }];
    const p = start({ apps: games(1, 2, 5), summaries: spoken(1, 2, 5), collections });
    const sources = [filterBy(DUBBED), { type: "collection", collectionId: "c1" }];
    expect(await p.ids({ type: "composite", sources })).toEqual([5]);
    expect(p.languages.asked).toEqual([[5, 1, 2]]);
    await p.end();
  });

  it("ask only the games the conditions around leave open, in a group, a collection or a joined list", async () => {
    const INSTALLED = { filter: "installed" };
    const apps = [game(1, { installed: true }), game(2), game(3), game(4, { installed: true })];
    const collections = [{ id: "c1", name: "Picked", appIds: [2, 4] }];
    const world = { apps, summaries: spoken(1, 2, 3, 4), collections };
    const asks = async (source: Doc) => {
      const p = start(world);
      await p.ids(source);
      await p.end();
      return p.languages.asked;
    };
    const both = { match: "all", conditions: [INSTALLED, DUBBED] };
    const either = {
      match: "any",
      conditions: [INSTALLED, { match: "all", conditions: [DUBBED] }],
    };
    const picked = { type: "collection", collectionId: "c1" };
    expect(await asks(filterBy(both))).toEqual([[1, 4]]);
    expect(await asks(filterBy(either))).toEqual([[2, 3]]);
    expect(await asks({ ...picked, childFilter: not(DUBBED) })).toEqual([[2, 4]]);
    const joined = { type: "composite", sources: [picked, filterBy(INSTALLED)] };
    expect(await asks({ ...joined, postFilter: DUBBED })).toEqual([[2, 4, 1]]);
    expect(await asks({ ...joined, childFilter: both })).toEqual([[4, 1]]);
    expect(await asks(filterBy({ match: "all", conditions: [INSTALLED] }))).toEqual([]);
  });

  it("ask nothing where the summary lacks the language, whatever the kinds", async () => {
    const p = start({ apps: games(1, 2), summaries: { 1: ["en"], 2: ["en", "ja"] } });
    expect(await p.by(kinds({ audio: true, subtitles: true }))).toEqual([]);
    expect(await p.by(not(kinds({ audio: true, subtitles: true })))).toEqual([1, 2]);
    expect(p.languages.asked).toEqual([]);
    await p.end();
  });

  it("read nothing of the record and ask nothing with no condition on a language", async () => {
    const shelves = [shelf("installed", { filter: "installed" })];
    const p = start({ apps: APPS, summaries, shelves });
    const stop = p.show("installed");
    await p.env.advance(10_000);
    expect(p.drawn("installed")).toEqual([]);
    expect(p.storage.calls.filter((call) => call.includes("cache"))).toEqual([]);
    expect(p.languages.asked).toEqual([]);
    stop();
    await p.by(DUBBED);
    expect(p.storage.calls.filter((call) => call.includes("cache")).length).toBeGreaterThan(0);
    await p.end();
  });

  it("answer nothing by kind, and ask and read nothing, where the place gives no languages", async () => {
    const env = manualEnvironment(NOW);
    const library = fakeLibrary(games(1, 2));
    const storage = memoryStorage();
    const doc = { ...migrate(defaultSettings()), ...ON };
    const online = createOnline({ storage, library, environment: env, document: () => doc });
    const document = { current: () => doc as never, subscribe: () => () => {} };
    const core = activate({
      host: fakeHost(),
      environment: env,
      library,
      document,
      storage,
      onlineData: online,
    });
    const ids = async (condition: Doc) => {
      const asked = { id: "s", title: "S", limit: 50, source: filterBy(condition) };
      return (await settled(env, core.shelves.resolveShelf(asked))).ids;
    };
    expect(await ids(SOME)).toEqual([]);
    expect(await ids(not(SOME))).toEqual([]);
    expect(online.languages.pending()).toBe(0);
    expect(storage.calls.filter((call) => call.includes("cache"))).toEqual([]);
    await core.teardown();
    await online.end();
  });
});

describe("the asks for the languages' lists", () => {
  const ROW = [1, 2, 3, 4, 5, 6, 7, 8];
  const store = Object.fromEntries(ROW.map((id) => [id, listed(SPOKEN, SPOKEN, SPOKEN)]));
  const shelves = [shelf("dubbed", DUBBED), shelf("subtitled", SUBTITLED)];

  it("ask each game once for two shelves, tell the first group at once, then every 5 s, and the last", async () => {
    const p = start({
      apps: games(...ROW),
      summaries: spoken(...ROW),
      store,
      groupSize: 1,
      every: 900,
      shelves,
    });
    p.show("dubbed");
    p.show("subtitled");
    await p.env.advance(0);
    expect(p.languages.asked).toEqual([ROW]);
    expect([p.times("dubbed"), p.drawn("dubbed")]).toEqual([1, []]);
    const heard: number[] = [];
    p.online.languages.subscribe(() => heard.push(p.online.languages.pending()));
    await p.env.advance(900);
    expect([p.times("dubbed"), p.drawn("dubbed")]).toEqual([2, [1]]);
    await p.env.advance(4_900);
    expect([p.times("dubbed"), p.drawn("dubbed")]).toEqual([2, [1]]);
    await p.env.advance(100);
    expect([p.times("dubbed"), p.drawn("dubbed")]).toEqual([3, [1, 2, 3, 4, 5, 6]]);
    await p.env.advance(1_300);
    expect([p.times("dubbed"), p.drawn("dubbed")]).toEqual([4, ROW]);
    expect([p.times("subtitled"), p.drawn("subtitled")]).toEqual([4, ROW]);
    expect(heard).toEqual([7, 6, 5, 4, 3, 2, 1, 0, 0]);
    expect(p.languages.asked).toEqual([ROW]);
    await p.end();
  });

  it("keep what a failed group left as it was and ask it again a minute later, not before", async () => {
    const p = start({
      apps: games(...ROW),
      summaries: spoken(...ROW),
      store,
      groupSize: 2,
      shelves,
    });
    p.languages.failing.add(5);
    p.show("dubbed");
    await p.env.advance(2_000);
    expect(p.drawn("dubbed")).toEqual([1, 2]);
    await p.env.advance(1_000);
    expect(p.drawn("dubbed")).toEqual([1, 2, 3, 4]);
    expect(p.online.languages.pending()).toBe(0);
    expect(p.online.languages.unanswered()).toBe(4);
    p.languages.failing.clear();
    await p.env.advance(58_000);
    p.core.live.refresh("dubbed");
    await p.env.advance(0);
    expect(p.languages.asked).toEqual([ROW]);
    await p.env.advance(2_000);
    p.core.live.refresh("dubbed");
    await p.env.advance(0);
    expect(p.languages.asked).toEqual([ROW, [5, 6, 7, 8]]);
    await p.env.advance(2_000);
    expect(p.drawn("dubbed")).toEqual(ROW);
    expect(p.online.languages.unanswered()).toBe(0);
    await p.end();
  });

  it("answer from an entry past its age while it is asked again, and ask again lists the summary is ahead of", async () => {
    const storage = memoryStorage();
    const old = { apps: games(1), summaries: spoken(1), store: { 1: listed(SPOKEN, SPOKEN) } };
    await kept(storage, { ...old, at: NOW - 15 * DAY });
    const behind = { apps: games(2), summaries: spoken(2), store: { 2: listed(["en"], ["en"]) } };
    await kept(storage, { ...behind, at: NOW - 2 * DAY });
    const fresh = { apps: games(3), summaries: spoken(3), store: { 3: listed(["en"], ["en"]) } };
    await kept(storage, { ...fresh, at: NOW - DAY / 2 });
    const now = { 1: listed(SPOKEN, ["en"]), 2: listed(SPOKEN, SPOKEN), 3: listed(SPOKEN, SPOKEN) };
    const p = start({ apps: games(1, 2, 3), summaries: spoken(1, 2, 3), store: now, storage });
    expect(await p.by(DUBBED)).toEqual([1]);
    expect(p.languages.asked).toEqual([[2, 1]]);
    await p.env.advance(1_000);
    expect(await p.by(DUBBED)).toEqual([2]);
    expect(p.languages.asked).toEqual([[2, 1]]);
    await p.end();
  });

  // What a shelf that resolves every minute asks of the game after its lists aged.
  async function askedEachMinute(minutes: number, world: Partial<World>, failing = false) {
    const storage = memoryStorage();
    const old = { apps: games(1), summaries: spoken(1), store: { 1: listed(SPOKEN, SPOKEN) } };
    await kept(storage, { ...old, at: NOW - 15 * DAY });
    const p = start({ ...old, ...world, storage });
    if (failing) p.languages.failing.add(1);
    const drawn: (readonly number[])[] = [];
    for (let i = 0; i < minutes; i++) {
      drawn.push(await p.by(DUBBED));
      await p.env.advance(60_000);
    }
    return { p, drawn };
  }

  it("keep the lists of a game no group brings anymore as its answer, and ask it again a day later", async () => {
    const { p, drawn } = await askedEachMinute(30, {}, true);
    expect(p.languages.asked).toEqual([[1]]);
    expect(drawn.at(-1)).toEqual([1]);
    expect(p.online.languages.unanswered()).toBe(0);
    await p.env.advance(DAY);
    await p.by(DUBBED);
    expect(p.languages.asked).toEqual([[1], [1]]);
    await p.end();
  });

  it("take complete lists with no language as the answer for as long as any other", async () => {
    const { p } = await askedEachMinute(2, { store: { 1: listed([]) } });
    expect(await p.by(DUBBED)).toEqual([]);
    await p.env.advance(13 * DAY);
    await p.by(DUBBED);
    expect(p.languages.asked).toEqual([[1]]);
    await p.env.advance(DAY);
    await p.by(DUBBED);
    expect(p.languages.asked).toEqual([[1], [1]]);
    await p.end();
  });

  it("stop asking once the online features are turned off, keeping what came", async () => {
    const p = start({ apps: games(...ROW), summaries: spoken(...ROW), store, groupSize: 2 });
    expect(await p.by(DUBBED)).toEqual([]);
    await p.env.advance(1_000);
    p.document.set(OFF);
    await p.env.advance(0);
    expect(p.online.languages.pending()).toBe(0);
    await p.env.advance(120_000);
    expect(await p.by(DUBBED)).toEqual([1, 2]);
    expect(p.languages.asked).toEqual([ROW]);
    await p.end();
  });

  it("count no game as unanswered for being turned off, and ask the rest at once when back on", async () => {
    const p = start({ apps: games(...ROW), summaries: spoken(...ROW), store, groupSize: 2 });
    expect(await p.by(DUBBED)).toEqual([]);
    await p.env.advance(1_000);
    p.document.set(OFF);
    await p.env.advance(10_000);
    expect([p.online.languages.pending(), p.online.languages.unanswered()]).toEqual([0, 0]);
    p.document.set(ON);
    expect(await p.by(DUBBED)).toEqual([1, 2]);
    await p.env.advance(0);
    expect(p.languages.asked).toEqual([ROW, [3, 4, 5, 6, 7, 8]]);
    await p.env.advance(3_000);
    expect(await p.by(DUBBED)).toEqual(ROW);
    await p.end();
  });

  it("answer at once from the record in a later session, and measure and clear it as a cache group", async () => {
    const storage = memoryStorage();
    const world = { apps: games(...ROW), summaries: spoken(...ROW), store };
    await kept(storage, world);
    const p = start({ ...world, storage });
    expect(await p.by(DUBBED)).toEqual(ROW);
    expect(p.languages.asked).toEqual([]);
    const group = p.online.groups.languages;
    expect(await group.size()).toBeGreaterThan(ROW.length * 20);
    await group.clear();
    expect(await group.size()).toBe(0);
    p.document.set(OFF);
    expect(await p.by(DUBBED)).toEqual([]);
    expect(await p.by(SOME)).toEqual(ROW);
    await p.end();
  });

  // A shelf on screen over a big library, with nothing changing but what the store brings.
  async function filled(ids: readonly number[], world: Partial<World> = {}) {
    const lists = listed([...EVERY, ...SPOKEN], SPOKEN, [...EVERY, ...SPOKEN]);
    const p = start({
      apps: games(...ids),
      summaries: spoken(...ids),
      store: Object.fromEntries(ids.map((id) => [id, lists])),
      groupSize: 500,
      shelves: [{ ...shelf("dubbed", DUBBED), limit: undefined, unlimited: true }],
      ...world,
    });
    p.show("dubbed");
    await p.env.advance(10 * 60_000);
    return p;
  }
  const EVERY = "en de fr it ko es es-419 zh-CN zh-TW ru th ja pl da nl fi no sv hu cs tr uk".split(
    " ",
  );
  const from = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i);

  it("ask nothing in a later session of 12,000 games, nor of two accounts by turns", async () => {
    const storage = memoryStorage();
    const accounts = [from(1_000_000, 12_000), from(3_000_000, 6_000)];
    for (const ids of accounts) {
      const p = await filled(ids, { storage });
      expect(p.languages.asked).toEqual([ids]);
      await p.end();
    }
    for (const ids of accounts) {
      const p = await filled(ids, { storage, at: NOW + DAY });
      expect(p.languages.asked).toEqual([]);
      expect(p.drawn("dubbed")).toHaveLength(ids.length);
      await p.end();
    }
  });

  it("ask each game once in a session when the record has no room for them all, and list them all", async () => {
    const ids = from(1_000, 6_000);
    const long = Array.from({ length: 12 }, (_, i) => `x${String.fromCharCode(97 + i)}`);
    const lists = listed([...SPOKEN, ...long], SPOKEN, [...SPOKEN, ...long]);
    const store = Object.fromEntries(ids.map((id) => [id, lists]));
    const p = await filled(ids, { store });
    expect(p.languages.asked).toEqual([ids]);
    expect(p.online.languages.pending()).toBe(0);
    expect(ids.filter((id) => !p.online.languages.lists(id))).toEqual([]);
    expect(await p.online.groups.languages.size()).toBeLessThan(1_048_576);
    await p.end();
  });

  it.each([0, Math.floor(NOW / 1_000), Number.NaN])(
    "ask each game once when the place gives the lists the time %s",
    async (at) => {
      const store = Object.fromEntries(ROW.map((id) => [id, { ...listed(SPOKEN, SPOKEN), at }]));
      const p = start({ apps: games(...ROW), summaries: spoken(...ROW), store, shelves });
      p.show("dubbed");
      await p.env.advance(DAY / 2);
      expect(p.languages.asked).toEqual([ROW]);
      expect(p.drawn("dubbed")).toEqual(ROW);
      await p.end();
    },
  );

  it("ask a game that does not come further and further apart", async () => {
    const p = start({ apps: games(1), summaries: spoken(1), store });
    p.languages.failing.add(1);
    for (let i = 0; i < 240; i++) {
      await p.by(DUBBED);
      await p.env.advance(30_000);
    }
    expect(p.languages.asked).toHaveLength(7);
    await p.end();
  });

  it("end the asking at once when the online features are turned off", async () => {
    const p = start({ apps: games(...ROW), summaries: spoken(...ROW), store, groupSize: 2 });
    await p.by(DUBBED);
    expect(p.languages.ended()).toEqual([false]);
    p.document.set(OFF);
    expect(p.languages.ended()).toEqual([true]);
    await p.end();
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("no store");
      },
    ],
    ["never ends", () => new Promise<void>(() => {})],
  ] as const)("give up a call that %s, and ask again later", async (_, lists) => {
    const p = start({ apps: games(1), summaries: spoken(1), store });
    const given = p.languages.port.lists;
    Object.assign(p.languages.port, { lists });
    await p.by(DUBBED);
    await p.env.advance(5 * 60_000);
    expect(p.online.languages.pending()).toBe(0);
    expect(p.online.languages.unanswered()).toBe(1);
    Object.assign(p.languages.port, { lists: given });
    await p.env.advance(60_000);
    await p.by(DUBBED);
    await p.env.advance(1_000);
    expect(await p.by(DUBBED)).toEqual([1]);
    await p.end();
  });
});
