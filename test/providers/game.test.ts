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
