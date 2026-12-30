import type { RecommendationProviderDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { recommended, registerRecommended } from "../../src/recommendations/recommended";
import { snoozes } from "../../src/recommendations/snoozes";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment, memoryStorage } from "../support/fakes";

const provider = (
  id: string,
  entries: unknown[],
  extra: Partial<RecommendationProviderDescriptor> = {},
): RecommendationProviderDescriptor =>
  ({ id, displayName: id.toUpperCase(), resolve: async () => entries, ...extra }) as never;

function world(off: string[] = []) {
  const registry = createRegistry();
  const environment = manualEnvironment(0);
  const putOff = snoozes({ storage: memoryStorage(), clock: environment.clock });
  const source = recommended({ registry, snoozes: putOff, on: (owner) => !off.includes(owner) });
  return { registry, putOff, source };
}

describe("the Recommended source", () => {
  it("joins the providers' games, the highest score first, one entry a game", async () => {
    const w = world();
    w.registry.register(
      "recommendationProvider",
      "one",
      provider("one", [
        { appid: 1, score: 0.2 },
        { appid: 2, score: 0.9, reason: "Your friends play it", confidence: "observed" },
      ]),
    );
    w.registry.register(
      "recommendationProvider",
      "two",
      provider("two", [
        { appid: 1, score: 0.5, provenance: "Play history" },
        { appid: -3, score: 1 },
        { appid: 4, score: Number.NaN },
      ]),
    );
    expect(await w.source.resolve(10)).toEqual([2, 1, 4]);
    expect(w.source.why(2)).toMatchObject({
      from: "ONE",
      reason: "Your friends play it",
      confidence: "observed",
    });
    expect(w.source.why(1)).toMatchObject({
      providerId: "two",
      provenance: "Play history",
      score: 0.5,
    });
    expect(await w.source.resolve(1)).toEqual([2]);
  });

  it("leaves out the games put off and the integrations turned off", async () => {
    const w = world(["two"]);
    w.registry.register(
      "recommendationProvider",
      "one",
      provider("one", [
        { appid: 1, score: 1 },
        { appid: 2, score: 0 },
      ]),
    );
    w.registry.register("recommendationProvider", "two", provider("two", [{ appid: 3, score: 1 }]));
    w.putOff.put("one", 1, "week");
    expect(await w.source.resolve(10)).toEqual([2]);
  });

  it("gives nothing from a provider that throws", async () => {
    const w = world();
    w.registry.register(
      "recommendationProvider",
      "one",
      provider("one", [], {
        resolve: async () => {
          throw new Error("down");
        },
      }),
    );
    expect(await w.source.resolve(10)).toEqual([]);
  });

  it("refreshes its shelves when a provider comes or a game is put off", () => {
    const w = world();
    const refreshed: string[] = [];
    const sources: string[] = [];
    const stop = registerRecommended(
      { registerShelfSource: (d: { id: string }) => void sources.push(d.id) } as never,
      w.source,
      (id) => refreshed.push(id),
    );
    w.registry.register("recommendationProvider", "one", provider("one", []));
    w.putOff.put("one", 1, "day");
    stop();
    w.putOff.put("one", 2, "day");
    expect(sources).toEqual(["recommended"]);
    expect(refreshed).toEqual(["recommended", "recommended"]);
  });
});
