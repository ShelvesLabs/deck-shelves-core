import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { CellRead } from "../../src/broker/broker";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const journal = () => ({ records: [], next: 1 });

describe("the game and device providers", () => {
  it("give each official field, leaving unknown what the place does not give", async () => {
    const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
    const library = fakeLibrary([
      {
        appId: 1,
        name: "Pebble Quest",
        installed: true,
        lastPlayed: 0,
        released: 0,
        playtimeMinutes: 0,
        sizeOnDiskBytes: 2_097_152,
        displayStatus: 19,
        kind: "music",
      },
      { appId: 2, name: "Gale Sprint", installed: false, sizeOnDiskBytes: 0 },
      { appId: 3, name: "Retro Racer 64", kind: "shortcut", sizeOnDiskBytes: 10 },
    ]);
    const core = activate({ host: fakeHost(), environment: env, library, journal: journal() });
    const fields = [...core.broker.fields().values()]
      .filter((f) => f.descriptor.scope === "game")
      .map((f) => f.descriptor.id);
    const snap = await settled(
      env,
      core.broker.snapshot({ scope: "game", entities: ["1", "2", "3"], fields }),
    );
    const at = (field: string, app: string): CellRead | undefined =>
      snap.cells.get(field)?.get(app);
    expect(at("game.playtime", "1")).toEqual({ state: "known", value: 0 });
    expect(at("game.lastPlayed", "1")?.state).toBe("unknown");
    expect(at("game.releaseDate", "1")?.state).toBe("unknown");
    expect(at("game.sizeOnDisk", "1")).toEqual({ state: "known", value: 2 });
    expect(at("game.sizeOnDisk", "2")?.state).toBe("unknown");
    expect(at("game.kind", "1")).toEqual({ state: "known", value: "soundtrack" });
    expect(at("game.statusGroups", "1")).toEqual({
      state: "known",
      value: ["queued", "update_queued"],
    });
    expect(at("game.installed", "3")).toEqual({ state: "known", value: true });
    expect(at("game.nonSteam", "3")).toEqual({ state: "known", value: true });
    expect(at("game.friendsPlayingNow", "1")?.state).toBe("unknown");
    expect(at("game.price", "1")?.state).toBe("unknown");
    expect(at("game.playtime", "2")?.state).toBe("unknown");
    const device = await settled(
      env,
      core.broker.snapshot({
        scope: "device",
        entities: ["local"],
        fields: ["device.batteryLevel"],
      }),
    );
    expect(device.cells.get("device.batteryLevel")?.get("local")?.state).toBe("unknown");
    await core.teardown();
  });

  it("give a game's languages from the place's summary and the store's lists", async () => {
    const env = manualEnvironment();
    const read: number[] = [];
    const languages = {
      of(appId: number) {
        read.push(appId);
        return appId === 3 ? undefined : ["en", "pt-BR"];
      },
      lists: async () => {},
    };
    const library = fakeLibrary(
      [
        { appId: 1, name: "Summary alone" },
        { appId: 2, name: "With the store's lists" },
        { appId: 3, name: "Nothing said" },
      ],
      { languages },
    );
    const lists = { complete: true, interface: ["en", "pt-BR"], audio: ["en"], subtitles: ["en"] };
    const core = activate({
      host: fakeHost(),
      environment: env,
      library,
      journal: journal(),
      languageLists: (appId) => (appId === 2 || appId === 9 ? lists : undefined),
    });
    const fields = [
      "game.languages",
      "game.interfaceLanguages",
      "game.audioLanguages",
      "game.subtitleLanguages",
      "game.audioLanguagesComplete",
    ];
    const entities = ["1", "2", "3", "9"];
    const snap = await settled(env, core.broker.snapshot({ scope: "game", entities, fields }));
    const at = (field: string, app: string) => snap.cells.get(field)?.get(app);
    const known = (value: unknown) => ({ state: "known", value });
    expect(at("game.languages", "1")).toEqual(known(["en", "pt-BR"]));
    expect(at("game.audioLanguages", "1")?.state).toBe("unknown");
    expect(at("game.audioLanguagesComplete", "1")?.state).toBe("unknown");
    expect(at("game.interfaceLanguages", "2")).toEqual(known(["en", "pt-BR"]));
    expect(at("game.audioLanguages", "2")).toEqual(known(["en"]));
    expect(at("game.audioLanguagesComplete", "2")).toEqual(known(true));
    expect(fields.map((field) => at(field, "3")?.state)).toEqual(fields.map(() => "unknown"));
    // A game the library does not list has what the store's lists say.
    expect(at("game.languages", "9")).toEqual(known(["en", "pt-BR"]));
    expect(at("game.subtitleLanguages", "9")).toEqual(known(["en"]));
    // Each game's languages are worked out once, whatever the number of fields.
    expect(read.sort()).toEqual([1, 2, 3, 9]);
    await core.teardown();
  });

  it("know no language where the place gives none", async () => {
    const env = manualEnvironment();
    const library = fakeLibrary([{ appId: 1, name: "A" }]);
    const core = activate({ host: fakeHost(), environment: env, library, journal: journal() });
    const query = { scope: "game" as const, entities: ["1"], fields: ["game.languages"] };
    const snap = await settled(env, core.broker.snapshot(query));
    expect(snap.cells.get("game.languages")?.get("1")?.state).toBe("unknown");
    const shelf = (negate: boolean) => ({
      id: "s",
      title: "S",
      source: {
        type: "filter",
        filter: {
          condition: {
            filter: "gameLanguage",
            options: { language: "pt-BR", interface: true, subtitles: true, audio: true },
            negate,
          },
        },
      },
    });
    expect((await settled(env, core.shelves.resolveShelf(shelf(false)))).ids).toEqual([]);
    expect((await settled(env, core.shelves.resolveShelf(shelf(true)))).ids).toEqual([]);
    await core.teardown();
  });

  it("keeps the library's cells loading until its first listing", async () => {
    const env = manualEnvironment();
    const library = fakeLibrary([{ appId: 1, name: "A" }], {}, false);
    const core = activate({ host: fakeHost(), environment: env, library, journal: journal() });
    const ask = () =>
      core.broker.snapshot({ scope: "game", entities: ["1"], fields: ["game.name"] });
    expect((await settled(env, ask())).completeness).toBe("loading");
    library.load();
    await env.advance(0);
    expect((await settled(env, ask())).cells.get("game.name")?.get("1")).toEqual({
      state: "known",
      value: "A",
    });
    await core.teardown();
  });

  it("say a game ran without a network only when the history knows it, and tell when it learns", async () => {
    const env = manualEnvironment();
    const offline = new Set([1]);
    const listeners = new Set<() => void>();
    const playedOffline = {
      has: (app: number) => offline.has(app),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const library = fakeLibrary([
      { appId: 1, name: "A" },
      { appId: 2, name: "B" },
    ]);
    const core = activate({
      host: fakeHost(),
      environment: env,
      library,
      journal: journal(),
      playedOffline,
    });
    const query = { scope: "game" as const, entities: ["1", "2"], fields: ["game.playedOffline"] };
    const ask = async () => (await settled(env, core.broker.snapshot(query))).cells;
    expect((await ask()).get("game.playedOffline")?.get("1")).toEqual({
      state: "known",
      value: true,
    });
    expect((await ask()).get("game.playedOffline")?.get("2")?.state).toBe("unknown");
    const changed: unknown[] = [];
    const stop = core.broker.subscribe(query, (c) => changed.push(...c));
    offline.add(2);
    for (const listener of listeners) listener();
    await env.advance(0);
    expect(changed.length).toBeGreaterThan(0);
    expect((await ask()).get("game.playedOffline")?.get("2")?.state).toBe("known");
    stop();
    await core.teardown();
  });
});
