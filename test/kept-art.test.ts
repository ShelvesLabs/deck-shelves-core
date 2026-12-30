// The store's art kept on the device, as the start and the caches section use it.
import type { ArtStore } from "@shelveslabs/data/art";
import { memoryArtPorts } from "@shelveslabs/data/testing";
import { describe, expect, it, vi } from "vitest";
import { presentation } from "../src/presentation";
import { type CoreBindings, startCore } from "../src/start";
import { recordingCache } from "./support/art";
import { fakeHost } from "./support/host";
import { kit } from "./support/kit";
import { settled } from "./support/settle";

const STORE = "https://images.example.com";
const COVER = `${STORE}/covers/7.jpg`;
const HERO = `${STORE}/heroes/7.jpg`;
const CLIENT = "/assets/7/library.jpg";
const BOX = "data-art-1";
const shown = expect.stringMatching(/^blob:/);

function recordingImages(calls: string[]): ArtStore {
  return {
    name: "test",
    peek: () => undefined,
    ask: async (address) => address,
    keep: () => {},
    warm: async (count) => {
      calls.push(`warm ${count}`);
      return 0;
    },
    expire: async () => {
      calls.push("expire");
      return { ok: true, value: 0 };
    },
    clear: async () => {
      calls.push("clear");
      return { ok: true, value: undefined };
    },
    measure: async () => ({
      ok: true,
      value: { held: 1, heldBytes: 100, kept: 2, keptBytes: 2048 },
    }),
    end: () => void calls.push("end"),
  };
}

async function startedWith(images: ArtStore) {
  const k = kit();
  const start = startCore({ ...k.bindings, images }, { host: fakeHost() });
  const features = start.features;
  if (!features) throw new Error("no features");
  await settled(k.env, features.started, 1_000);
  return { ...k, start, features };
}

describe("the store's art kept on the device", () => {
  it("comes into memory a while after the first Home draw, the old going after, and ends with the core", async () => {
    const calls: string[] = [];
    const s = await startedWith(recordingImages(calls));
    await s.env.advance(10_000);
    expect(calls).toEqual([]);
    s.features.safeMode.completed();
    s.features.safeMode.completed();
    await s.env.advance(5_000);
    expect(calls).toEqual(["warm 64", "expire"]);
    await s.start.teardown();
    expect(calls).toEqual(["warm 64", "expire", "end"]);
  });

  it("is a cache group of its own, measured by the bytes kept and cleared", async () => {
    const calls: string[] = [];
    const s = await startedWith(recordingImages(calls));
    const facade = presentation(s.start, { ...s.bindings, images: recordingImages(calls) });
    if (!facade) throw new Error("no facade");
    const group = facade.caches.store_art;
    expect(await group?.size()).toBe(2048);
    await group?.clear();
    expect(calls).toEqual(["clear"]);
    expect(await facade.caches.images?.size()).toBe(0);
    expect(presentation(s.start, s.bindings)?.caches.store_art).toBeUndefined();
    await s.start.teardown();
  });
});

type ArtBindings = Pick<CoreBindings, "artCache" | "images">;

async function startedOn(art: ArtBindings) {
  const k = kit();
  const bindings = { ...k.bindings, ...art };
  const start = startCore(bindings, { host: fakeHost() });
  const { features, activation } = start;
  if (!features || !activation) throw new Error("no features");
  await settled(k.env, features.started, 1_000);
  const group = presentation(start, bindings)?.caches.store_art;
  const homeDrawn = async () => {
    features.safeMode.completed();
    await k.env.advance(5_000);
  };
  return { env: k.env, start, art: activation.art, group, homeDrawn };
}

describe("the store's art read through the Art cache", () => {
  it("draws store art through the cache it opened, the client's as it is", async () => {
    const platform = memoryArtPorts();
    platform.serve(COVER, 1000);
    platform.serve(HERO, 2000);
    const s = await startedOn({ artCache: { origins: [STORE], platform } });
    expect(s.art.drawn(COVER)).toBe(COVER);
    expect(await s.art.ready(COVER)).toEqual(shown);
    expect(s.art.drawn(COVER)).toEqual(shown);
    expect(await s.art.ready(CLIENT)).toBe(CLIENT);
    s.art.loaded(7, "hero", HERO);
    await vi.waitFor(() => expect(platform.kept(BOX)).toEqual([COVER, HERO]));
    expect(platform.names()).toEqual([BOX]);
    expect(await s.group?.size()).toBe(3000);
    await s.start.teardown();
    platform.flush();
    expect(platform.live()).toEqual([]);
  });

  it("shows in the next activation what the last one kept, with no download", async () => {
    const platform = memoryArtPorts();
    platform.serve(COVER, 1000);
    platform.serve(HERO, 2000);
    const first = await startedOn({ artCache: { origins: [STORE], platform } });
    await first.art.ready(COVER);
    await first.art.ready(HERO);
    await first.start.teardown();
    const second = await startedOn({ artCache: { origins: [STORE], platform } });
    expect(second.art.drawn(HERO)).toBe(HERO);
    expect(await second.art.ready(COVER)).toEqual(shown);
    await second.homeDrawn();
    expect(second.art.drawn(HERO)).toEqual(shown);
    expect(platform.downloads).toEqual([COVER, HERO]);
    await second.start.teardown();
  });

  it("keeps within the library's limits and clears from the caches section", async () => {
    const platform = memoryArtPorts();
    const s = await startedOn({ artCache: { origins: [STORE], platform } });
    const cover = (n: number) => `${STORE}/covers/${n}.jpg`;
    for (let n = 0; n <= 1000; n++) {
      platform.serve(cover(n), 10);
      await s.art.ready(cover(n));
      await s.env.advance(1);
    }
    await vi.waitFor(() => expect(platform.kept(BOX)).toHaveLength(1000));
    expect(platform.kept(BOX)).not.toContain(cover(0));
    expect(s.art.drawn(cover(680))).toBe(cover(680));
    expect(s.art.drawn(cover(681))).toEqual(shown);
    expect(await s.group?.size()).toBe(10_000);
    await s.group?.clear();
    expect(platform.kept(BOX)).toEqual([]);
    expect(s.art.drawn(cover(1000))).toBe(cover(1000));
    expect(await s.group?.size()).toBe(0);
    await s.start.teardown();
  });

  it("holds in memory alone on a platform without boxes", async () => {
    const { fetch, urls, respond, ...memory } = memoryArtPorts();
    memory.serve(COVER, 1000);
    const s = await startedOn({
      artCache: { origins: [STORE], platform: { fetch, urls, respond } },
    });
    expect(await s.art.ready(COVER)).toEqual(shown);
    expect(memory.names()).toEqual([]);
    expect(await s.group?.size()).toBe(0);
    await s.start.teardown();
    expect(memory.live()).toEqual([]);
    expect(s.art.drawn(COVER)).toBe(COVER);
  });

  it("draws every address as it is without a platform, the group empty", async () => {
    const s = await startedOn({ artCache: { origins: [STORE], platform: undefined } });
    expect(await s.art.ready(COVER)).toBe(COVER);
    expect(s.art.drawn(COVER)).toBe(COVER);
    expect(await s.group?.size()).toBe(0);
    await expect(s.group?.clear()).resolves.toBeUndefined();
    await s.start.teardown();
  });

  it("draws the address when a download fails, an earlier kept copy still", async () => {
    const platform = memoryArtPorts();
    platform.serve(COVER, 1000);
    const first = await startedOn({ artCache: { origins: [STORE], platform } });
    await first.art.ready(COVER);
    await first.start.teardown();
    platform.break("fetch");
    const second = await startedOn({ artCache: { origins: [STORE], platform } });
    expect(await second.art.ready(HERO)).toBe(HERO);
    expect(await second.art.ready(COVER)).toEqual(shown);
    expect(platform.kept(BOX)).toEqual([COVER]);
    await second.start.teardown();
  });

  it("makes the same calls on a ready cache, and none on Images", async () => {
    const calls: string[] = [];
    const untouched: string[] = [];
    const s = await startedOn({
      artCache: { cache: recordingCache(calls) },
      images: recordingCache(untouched),
    });
    s.art.drawn(COVER);
    await s.art.ready(COVER);
    s.art.loaded(7, "portrait", COVER);
    await s.homeDrawn();
    expect(await s.group?.size()).toBe(2048);
    await s.group?.clear();
    await s.start.teardown();
    expect(calls).toEqual([
      `peek ${COVER}`,
      `ask ${COVER}`,
      `keep ${COVER}`,
      "warm 64",
      "expire",
      "measure",
      "clear",
      "end",
    ]);
    expect(untouched).toEqual([]);
  });

  it("reads Images in place of an Art cache whose origins were refused", async () => {
    const calls: string[] = [];
    const platform = memoryArtPorts();
    const artCache = { origins: [`${STORE}/covers`], platform };
    const s = await startedOn({ artCache, images: recordingCache(calls) });
    expect(s.start.diagnostics().unavailable).toContain("artCache");
    s.art.drawn(COVER);
    await s.homeDrawn();
    await s.group?.clear();
    await s.start.teardown();
    expect(calls).toEqual([`peek ${COVER}`, "warm 64", "expire", "clear", "end"]);
    const bare = await startedOn({ artCache });
    expect(await bare.art.ready(COVER)).toBe(COVER);
    expect(bare.group).toBeUndefined();
    expect(platform.names()).toEqual([]);
    await bare.start.teardown();
  });
});
