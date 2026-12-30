// The cache of the store's art the core opens: where it keeps, what it shows without the network,
// its limits, its clearing and its end.
import { memoryArtPorts } from "@shelveslabs/data/testing";
import { describe, expect, it } from "vitest";
import type { ArtCachePort } from "../../src/ports";
import { storeArt } from "../../src/shelves/art-cache";
import { recordingCache } from "../support/art";
import { recordingLog } from "../support/fakes";

const STORE = "https://images.example.com";
const BOX = "data-art-1";
const DAY = 24 * 60 * 60 * 1000;
const cover = (n: number) => `${STORE}/covers/${n}.jpg`;
const shown = expect.stringMatching(/^blob:/);

function place(platform = memoryArtPorts()) {
  let now = Date.parse("2026-10-15T15:00:00Z");
  const clock = { now: () => now };
  const open = () => {
    const { cache } = storeArt({ origins: [STORE], platform }, clock);
    if (!cache) throw new Error("no cache");
    return cache;
  };
  const pass = (ms: number) => {
    now += ms;
  };
  return { platform, clock, open, pass };
}

describe("the cache of the store's art", () => {
  it("is none without the port, and the given one when it comes ready", () => {
    const { clock } = place();
    const calls: string[] = [];
    const cache = recordingCache(calls);
    expect(storeArt(undefined, clock)).toEqual({ unavailable: [] });
    expect(storeArt({ cache }, clock)).toEqual({ cache, unavailable: [] });
    expect(calls).toEqual([]);
  });

  it("keeps an asked image of its origins once, in the data library's box", async () => {
    const { platform, open } = place();
    platform.serve(cover(1), 1000);
    const cache = open();
    const address = await cache.ask(cover(1));
    expect(address).toEqual(shown);
    expect(cache.peek(cover(1))).toBe(address);
    expect(await cache.ask(cover(1))).toBe(address);
    expect(await cache.ask("https://other.example/1.jpg")).toBe("https://other.example/1.jpg");
    expect(platform.downloads).toEqual([cover(1)]);
    expect(platform.names()).toEqual([BOX]);
    expect(platform.kept(BOX)).toEqual([cover(1)]);
  });

  it("shows without the network what an earlier activation kept", async () => {
    const { platform, open } = place();
    platform.serve(cover(1), 1000);
    const first = open();
    await first.ask(cover(1));
    first.end();
    platform.break("fetch");
    const second = open();
    expect(second.peek(cover(1))).toBeUndefined();
    expect(await second.ask(cover(1))).toEqual(shown);
    expect(await second.ask(cover(2))).toBe(cover(2));
    expect(platform.downloads).toEqual([cover(1)]);
  });

  it("ages what it keeps by the place's clock", async () => {
    const { platform, open, pass } = place();
    platform.serve(cover(1), 1000);
    const cache = open();
    await cache.ask(cover(1));
    cache.end();
    pass(8 * DAY);
    const later = open();
    expect(await later.ask(cover(1))).toEqual(shown);
    expect(platform.downloads).toEqual([cover(1), cover(1)]);
    pass(31 * DAY);
    expect(await later.expire()).toEqual({ ok: true, value: 1 });
    expect(platform.kept(BOX)).toEqual([]);
  });

  it("holds 320 images in memory and keeps 1000, the oldest leaving first", async () => {
    const { platform, open, pass } = place();
    const cache = open();
    for (let n = 0; n <= 1000; n++) {
      platform.serve(cover(n), 10);
      await cache.ask(cover(n));
      pass(1);
    }
    expect(cache.peek(cover(680))).toBeUndefined();
    expect(cache.peek(cover(681))).toEqual(shown);
    await cache.expire();
    expect(await cache.measure()).toEqual({
      ok: true,
      value: { held: 320, heldBytes: 3200, kept: 1000, keptBytes: 10_000 },
    });
    expect(platform.kept(BOX)).not.toContain(cover(0));
  });

  it("holds in memory alone without boxes, and nothing without a platform", async () => {
    const { platform, clock } = place();
    platform.serve(cover(1), 10);
    const { fetch, urls, respond } = platform;
    const held = storeArt({ origins: [STORE], platform: { fetch, urls, respond } }, clock).cache;
    expect(await held?.ask(cover(1))).toEqual(shown);
    expect(await held?.measure()).toMatchObject({ value: { held: 1, kept: 0 } });
    expect(platform.names()).toEqual([]);
    const none = storeArt({ origins: [STORE], platform: undefined }, clock).cache;
    expect(await none?.ask(cover(1))).toBe(cover(1));
    expect(none?.peek(cover(1))).toBeUndefined();
    expect(await none?.warm()).toBe(0);
    expect(platform.downloads).toEqual([cover(1)]);
  });

  it("lets go of memory and disk when cleared", async () => {
    const { platform, open } = place();
    platform.serve(cover(1), 1000);
    const cache = open();
    await cache.ask(cover(1));
    expect(await cache.clear()).toEqual({ ok: true, value: undefined });
    expect(await cache.measure()).toEqual({
      ok: true,
      value: { held: 0, heldBytes: 0, kept: 0, keptBytes: 0 },
    });
    expect(cache.peek(cover(1))).toBeUndefined();
    expect(platform.kept(BOX)).toEqual([]);
  });

  it("frees its addresses at the end and leaves the disk as it is", async () => {
    const { platform, open } = place();
    platform.serve(cover(1), 1000);
    const cache = open();
    const address = await cache.ask(cover(1));
    expect(platform.live()).toEqual([address]);
    cache.end();
    platform.flush();
    expect(platform.live()).toEqual([]);
    expect(await cache.ask(cover(1))).toBe(cover(1));
    await cache.clear();
    expect(platform.kept(BOX)).toEqual([cover(1)]);
  });

  it("leaves the port out, with one warning, when an origin is refused", () => {
    const { platform, clock } = place();
    for (const origin of [`${STORE}/covers`, `${STORE}/`, "ftp://images.example.com", "images"]) {
      const log = recordingLog();
      const refused = storeArt({ origins: [STORE, origin], platform }, clock, log);
      expect(refused).toEqual({ unavailable: ["artCache"] });
      expect(log.entries.map((entry) => entry.level)).toEqual(["warn"]);
    }
    expect(storeArt({ origins: ["images"], platform }, clock)).toEqual({
      unavailable: ["artCache"],
    });
    expect(platform.names()).toEqual([]);
  });

  it("leaves out a port bound with neither form", () => {
    const { clock } = place();
    expect(storeArt({} as ArtCachePort, clock)).toEqual({ unavailable: ["artCache"] });
  });
});
