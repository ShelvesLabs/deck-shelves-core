// The short descriptions kept between starts, per language: the next start answers from them at
// once, without the place or the store.
import { describe, expect, it } from "vitest";
import { describer } from "../../src/online/describe";
import {
  descriptionsKey,
  keptDescriptions,
  languageOf,
  MAX_KEPT,
} from "../../src/online/kept-descriptions";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeLibrary } from "../support/library";

function start(storage = memoryStorage()) {
  const env = manualEnvironment();
  let language = "pt-BR";
  const environment = { ...env, locale: { current: () => language, subscribe: () => () => {} } };
  let writes = 0;
  const counted = {
    ...storage,
    write: async (key: string, value: unknown) => {
      writes += 1;
      await storage.write(key, value);
    },
  };
  const kept = keptDescriptions(counted, environment);
  const speak = (tag: string) => {
    language = tag;
  };
  return { env, storage, kept, speak, writes: () => writes };
}

const asking = () => {
  const asked: string[] = [];
  const library = {
    ...fakeLibrary([]),
    descriptions: async (id: number) => {
      asked.push(`place ${id}`);
      return id === 1 ? { short: "From the place" } : {};
    },
  };
  const store = {
    shortDescription: async (id: number) => {
      asked.push(`store ${id}`);
      return id === 2 ? "From the store" : undefined;
    },
  };
  return { asked, library, store };
};

describe("the kept descriptions", () => {
  it("answer the next start at once, the place and the store not asked", async () => {
    const first = start();
    const one = asking();
    let now = 0;
    const describe = describer(one.library, one.store, () => now, first.kept);
    expect(await describe(1)).toEqual({ short: "From the place" });
    expect(await describe(2)).toEqual({});
    now = 5000;
    expect(await describe(2)).toEqual({ short: "From the store" });
    await first.env.advance(1500);
    expect(first.writes()).toBe(1);
    expect(await first.storage.read(descriptionsKey("pt-br"))).toEqual([
      [1, "From the place"],
      [2, "From the store"],
    ]);

    const next = start(first.storage);
    const two = asking();
    const again = describer(two.library, two.store, () => 0, next.kept);
    expect(await again(1)).toEqual({ short: "From the place" });
    expect(await again(2)).toEqual({ short: "From the store" });
    expect(two.asked).toEqual([]);
  });

  it("keep one record per language", async () => {
    const s = start();
    s.kept.keep(1, "Um jogo");
    s.speak("en-US");
    expect(await s.kept.get(1)).toBeUndefined();
    s.kept.keep(1, "A game");
    await s.env.advance(1500);
    expect(await s.storage.read(descriptionsKey("pt-br"))).toEqual([[1, "Um jogo"]]);
    expect(await s.storage.read(descriptionsKey("en-us"))).toEqual([[1, "A game"]]);
    expect([languageOf(undefined), languageOf("zh_Hant")]).toEqual(["en", "zhhant"]);
  });

  it("let the first written leave first past the limit", async () => {
    const s = start();
    for (let id = 1; id <= MAX_KEPT + 1; id++) s.kept.keep(id, `Game ${id}`);
    s.kept.keep(2, "Game two again");
    await s.env.advance(1500);
    const record = (await s.storage.read(descriptionsKey("pt-br"))) as [number, string][];
    expect(record).toHaveLength(MAX_KEPT);
    expect(record[0]).toEqual([2, "Game two again"]);
    expect(record.at(-1)).toEqual([MAX_KEPT + 1, `Game ${MAX_KEPT + 1}`]);
  });

  it("are forgotten by a reset, with the record of the language in use", async () => {
    const s = start();
    s.kept.keep(1, "Um jogo");
    await s.env.advance(1500);
    s.kept.keep(2, "Outro");
    await s.kept.clear();
    await s.env.advance(1500);
    expect(await s.kept.get(1)).toBeUndefined();
    expect(await s.storage.read(descriptionsKey("pt-br"))).toBeUndefined();
  });

  it("write once per pause, and what waits at the stop, then keep nothing", async () => {
    const s = start();
    s.kept.keep(1, "One");
    await s.env.advance(500);
    s.kept.keep(2, "Two");
    await s.env.advance(1000);
    expect(s.writes()).toBe(1);
    s.kept.keep(3, "Three");
    s.kept.stop();
    await s.env.advance(0);
    expect(s.writes()).toBe(2);
    s.kept.keep(4, "Four");
    await s.env.advance(1500);
    expect(s.writes()).toBe(2);
    expect(s.env.pending).toBe(0);
  });
});
