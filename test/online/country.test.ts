// The store country: asked at the start, and again at a refresh while no answer gave one.
import { describe, expect, it } from "vitest";
import { createOnline } from "../../src/online/online";
import { manualEnvironment, memoryStorage } from "../support/fakes";
import { fakeStore, SEARCHES, type StoreWorld } from "../support/store";

function start(country: string | undefined) {
  const world: { -readonly [K in keyof StoreWorld]: StoreWorld[K] } = {
    searches: { [SEARCHES[0]]: [{ id: 50, name: "Sale A" }] },
    country,
  };
  const network = fakeStore(world);
  let asked = 0;
  const counting = {
    ...network,
    country: () => {
      asked += 1;
      return Promise.resolve(world.country);
    },
  };
  const env = manualEnvironment();
  const online = createOnline({
    network: counting,
    storage: memoryStorage(),
    environment: env,
    document: () => ({ onlineFeaturesEnabled: true }),
  });
  const search = async () => {
    await online.source("store");
    return network.sent.filter((a) => a.includes("/search/")).map((a) => a.slice(-5));
  };
  const refresh = async () => {
    await online.refresh();
    await env.advance(0);
  };
  const sent = () =>
    network.sent.filter((a) => a.includes("/search/") || a.includes("/appdetails"));
  return { world, online, search, refresh, sent, asked: () => asked, env };
}

describe("the store country", () => {
  it("stays out of the addresses without one, so the store answers for where the request comes from", async () => {
    const p = start(undefined);
    await p.env.advance(0);
    await p.online.source("store");
    const sent = p.sent();
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.some((a) => a.includes("cc="))).toBe(false);
  });

  it("is asked again at a refresh while no answer gave one, then kept", async () => {
    const p = start(undefined);
    await p.env.advance(0);
    p.world.country = "BR";
    await p.refresh();
    expect(p.asked()).toBe(2);
    expect((await p.search()).at(-1)).toBe("cc=br");
    await p.refresh();
    expect(p.asked()).toBe(2);
  });

  it("is asked once when the first answer gives one", async () => {
    const p = start("de");
    await p.env.advance(0);
    await p.refresh();
    expect(p.asked()).toBe(1);
    expect((await p.search()).at(-1)).toBe("cc=de");
  });
});
