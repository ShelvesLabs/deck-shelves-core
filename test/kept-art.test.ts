// The store's art kept on the device, as the start and the caches section use it.
import type { ArtStore } from "@shelveslabs/data/art";
import { describe, expect, it } from "vitest";
import { presentation } from "../src/presentation";
import { startCore } from "../src/start";
import { fakeHost } from "./support/host";
import { kit } from "./support/kit";
import { settled } from "./support/settle";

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
