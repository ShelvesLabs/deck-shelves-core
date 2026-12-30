// The Art cache port: its two forms in the port set, in the kit and in an edition's bindings.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtPorts, ArtStore } from "@shelveslabs/data/art";
import { type MemoryArtPorts, memoryArtPorts } from "@shelveslabs/data/testing";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ArtCache, ArtCachePort, ArtPlatform } from "../src/index";
import { runPortKit } from "../src/port-kit";
import { PORTS, PORTS_VERSION, unavailable } from "../src/port-set";
import { storeArt } from "../src/shelves/art-cache";
import { type CoreBindings, startCore } from "../src/start";
import { barePlatform, recordingCache } from "./support/art";
import { fakeHost } from "./support/host";
import { kit, THURSDAY_3PM } from "./support/kit";

const STORE = "https://images.example.com";
const COVER = `${STORE}/covers/1.jpg`;
const CHECK = "art cache gives origins alone or a whole cache";

describe("the Art cache port", () => {
  it("counts as left out only the members of the form a binding filled", () => {
    const left = (artCache?: object) =>
      unavailable({ artCache }).filter((entry) => entry.startsWith("artCache"));
    expect(left()).toEqual(["artCache"]);
    expect(left({})).toEqual(["artCache.origins", "artCache.platform", "artCache.cache"]);
    expect(left({ origins: [STORE], platform: undefined })).toEqual(["artCache.platform"]);
    expect(left({ origins: [STORE], platform: barePlatform() })).toEqual([]);
    expect(left({ cache: recordingCache([]) })).toEqual([]);
    expect(PORTS.artCache.optional).toEqual(PORTS.artCache.members);
  });

  it("is filled by bindings written with the port's types alone", () => {
    const open: CoreBindings = { artCache: { origins: [STORE], platform: barePlatform() } };
    const none: CoreBindings = { artCache: { origins: [STORE], platform: undefined } };
    const ready: CoreBindings = { artCache: { cache: recordingCache([]) } };
    expect([open, none, ready].flatMap((b) => unavailable(b))).not.toContain("artCache");
    const written = readFileSync(join(import.meta.dirname, "support", "art.ts"), "utf8");
    expect(written).not.toContain("@shelveslabs/data");
  });

  it("takes the data library's store and platform as they are", () => {
    expectTypeOf<ArtStore>().toExtend<ArtCache>();
    expectTypeOf<ArtPorts>().toExtend<ArtPlatform>();
    expectTypeOf<MemoryArtPorts>().toExtend<ArtPlatform>();
    expectTypeOf<ArtPlatform>().toExtend<ArtPorts>();
  });
});

describe("the port kit on the Art cache", () => {
  const checked = async (artCache: object) => {
    const results = await runPortKit({ artCache }, { statedVersion: PORTS_VERSION });
    return results.find((r) => r.check === CHECK);
  };

  it("passes origins with or without a platform, and a cache it never calls", async () => {
    const calls: string[] = [];
    expect(
      await checked({ origins: [STORE, "http://mirror.example"], platform: undefined }),
    ).toEqual({ check: CHECK, ok: true });
    expect((await checked({ origins: [STORE], platform: barePlatform() }))?.ok).toBe(true);
    expect((await checked({ cache: recordingCache(calls) }))?.ok).toBe(true);
    expect(calls).toEqual([]);
    expect(
      (await runPortKit({}, { statedVersion: PORTS_VERSION })).map((r) => r.check),
    ).not.toContain(CHECK);
  });

  it("fails an origin that is more than a scheme and a host", async () => {
    for (const origin of [`${STORE}/covers`, `${STORE}/`, "ftp://images.example.com", "images", 7])
      expect(await checked({ origins: [STORE, origin], platform: undefined })).toMatchObject({
        ok: false,
        detail: "an origin that is not a scheme and a host",
      });
    expect((await checked({}))?.ok).toBe(false);
  });

  it("takes an origin exactly when the data library opens a cache on it", async () => {
    const origins: readonly (readonly [origin: string, taken: boolean])[] = [
      [STORE, true],
      ["http://mirror.example", true],
      [`${STORE}:8443`, true],
      [`${STORE}/covers`, false],
      [`${STORE}/`, false],
      [`${STORE}?size=2`, false],
      [`${STORE}#top`, false],
      ["https://images example.com", false],
      ["ftp://images.example.com", false],
      ["images.example.com", false],
      ["", false],
    ];
    for (const [origin, taken] of origins) {
      const port = { origins: [origin], platform: undefined };
      const kitTakes = (await checked(port))?.ok;
      const opens = storeArt(port, { now: () => THURSDAY_3PM }).cache !== undefined;
      expect({ origin, kitTakes, opens }).toEqual({ origin, kitTakes: taken, opens: taken });
    }
  });

  it("fails a platform or a cache that lacks a member", async () => {
    const { respond: _, ...platform } = barePlatform();
    expect(await checked({ origins: [STORE], platform })).toMatchObject({
      ok: false,
      detail: "the platform lacks respond",
    });
    const { warm: __, end: ___, ...cache } = recordingCache([]);
    expect(await checked({ cache })).toMatchObject({
      ok: false,
      detail: "the cache lacks warm, end",
    });
    expect((await checked({ cache: undefined }))?.ok).toBe(false);
  });
});

describe("the cache the core opens at its start", () => {
  const startedOn = (artCache: ArtCachePort, images?: ArtCache) => {
    const k = kit();
    const start = startCore({ ...k.bindings, artCache, images }, { host: fakeHost() });
    return { ...k, start, opened: start.features?.storeArt };
  };

  it("opens from the origins and the platform, and ends with the core", async () => {
    const platform = memoryArtPorts();
    platform.serve(COVER, 1000);
    const { start, opened } = startedOn({ origins: [STORE], platform });
    expect(start.diagnostics().unavailable).not.toContain("artCache");
    const address = await opened?.ask(COVER);
    expect(address).toMatch(/^blob:/);
    expect(platform.names()).toEqual(["data-art-1"]);
    await start.teardown();
    platform.flush();
    expect(platform.live()).toEqual([]);
    expect(await opened?.ask(COVER)).toBe(COVER);
  });

  it("dates what it keeps by the environment's clock", async () => {
    const platform = memoryArtPorts();
    platform.serve(COVER, 1000);
    const { start, opened } = startedOn({ origins: [STORE], platform });
    await opened?.ask(COVER);
    await start.teardown();
    const aWeekOn = { now: () => THURSDAY_3PM + 8 * 24 * 60 * 60 * 1000 };
    await storeArt({ origins: [STORE], platform }, aWeekOn).cache?.ask(COVER);
    expect(platform.downloads).toEqual([COVER, COVER]);
  });

  it("takes a ready cache as it is and ends it with the core", async () => {
    const calls: string[] = [];
    const cache = recordingCache(calls);
    const { start, opened } = startedOn({ cache });
    expect(opened).toBe(cache);
    await start.teardown();
    expect(calls).toEqual(["end"]);
  });

  it("lists the port as unavailable when its origins are refused", async () => {
    const platform = memoryArtPorts();
    const { start, opened } = startedOn({ origins: [`${STORE}/covers`], platform });
    expect(opened).toBeUndefined();
    expect(start.diagnostics().unavailable).toContain("artCache");
    const told = start.log.current().filter((entry) => entry.message.startsWith("art:"));
    expect(told.map((entry) => entry.level)).toEqual(["warn"]);
    await start.teardown();
    expect(platform.names()).toEqual([]);
  });
});
