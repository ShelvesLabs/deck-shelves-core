import type { BadgeProviderDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { cardBadges } from "../../src/badges/badges";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";

function world(off: string[] = []) {
  const registry = createRegistry();
  const environment = manualEnvironment(0);
  const badges = cardBadges({ registry, timers: environment.timers, on: (o) => !off.includes(o) });
  return { registry, environment, badges };
}

const marking = (
  id: string,
  asked: number[][],
  change?: (tell: (ids?: number[]) => void) => void,
) =>
  ({
    id,
    displayName: id,
    resolve: async (ids: readonly number[]) => {
      asked.push([...ids]);
      return ids.map((appid) => ({ appid, label: `${id} ${appid}`, tone: "positive" }));
    },
    subscribe: (tell: (ids?: number[]) => void) => {
      change?.(tell);
      return () => {};
    },
  }) as unknown as BadgeProviderDescriptor;

describe("the card badges", () => {
  it("asks for the cards drawn together at once, and once", async () => {
    const w = world();
    const asked: number[][] = [];
    w.registry.register("badgeProvider", "club", marking("club", asked));
    w.badges.ask(1);
    w.badges.ask(2);
    w.badges.ask(1);
    await w.environment.advance(100);
    expect(asked).toEqual([[1, 2]]);
    expect(w.badges.of(2)).toEqual([{ appid: 2, label: "club 2", tone: "positive" }]);
  });

  it("draws two a card at most, and none from an integration turned off", async () => {
    const w = world(["c"]);
    for (const id of ["a", "b", "c"]) w.registry.register("badgeProvider", id, marking(id, []));
    w.badges.ask(5);
    await w.environment.advance(100);
    expect(w.badges.of(5).map((b) => b.label)).toEqual(["a 5", "b 5"]);
  });

  it("asks again for the games a provider says changed, and drops one that leaves", async () => {
    const w = world();
    const asked: number[][] = [];
    let tell: (ids?: number[]) => void = () => {};
    const stop = w.registry.register(
      "badgeProvider",
      "club",
      marking("club", asked, (t) => (tell = t)),
    );
    w.badges.ask(1);
    w.badges.ask(2);
    await w.environment.advance(100);
    tell([2]);
    await w.environment.advance(100);
    expect(asked).toEqual([[1, 2], [2]]);
    stop();
    expect(w.badges.of(1)).toEqual([]);
  });
});
