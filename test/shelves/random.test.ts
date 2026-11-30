// A random order and a recipe's random pick come from the activation's seed: the same order while
// the plugin runs, a new one at its next start.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { worldLibrary, worldSources } from "../support/library";
import { settled } from "../support/settle";

const CLOCK = Date.parse("2026-10-15T15:00:00Z");
const DAY = 86_400_000;

function start() {
  const env = manualEnvironment(CLOCK);
  const core = activate({
    host: fakeHost(),
    environment: env,
    library: worldLibrary(),
    journal: { records: [], next: 1 },
    seed: () => 1,
    ...worldSources(),
  });
  return { env, core };
}

const shuffled = {
  id: "mix",
  title: "Mix",
  limit: 100,
  sort: "random",
  source: { type: "tab", tab: "all" },
};

describe("random orders", () => {
  it("keep a shelf's order for the whole activation, a day later and refreshed", async () => {
    const { env, core } = start();
    const first = await settled(env, core.shelves.resolveShelf(shuffled));
    await env.advance(DAY + 60_000);
    const later = await settled(env, core.shelves.resolveShelf(shuffled));
    core.live.refresh("mix");
    const refreshed = await settled(env, core.shelves.resolveShelf(shuffled));
    expect(later.ids).toEqual(first.ids);
    expect(refreshed.ids).toEqual(first.ids);
    expect(first.ids).not.toEqual([...first.ids].sort((a, b) => a - b));
    await core.teardown();
  });

  it("draw another order at the next activation", async () => {
    const at = async (time: number) => {
      const env = manualEnvironment(time);
      const core = activate({
        host: fakeHost(),
        environment: env,
        library: worldLibrary(),
        journal: { records: [], next: 1 },
        ...worldSources(),
      });
      const { ids } = await settled(env, core.shelves.resolveShelf(shuffled));
      await core.teardown();
      return ids;
    };
    expect(await at(CLOCK + DAY)).not.toEqual(await at(CLOCK));
  });

  it("keep a recipe's pick when its answer is asked anew", async () => {
    const { env, core } = start();
    const pick = { id: "pick", title: "Pick", limit: 10, mode: "random_pick" };
    const first = await settled(env, core.shelves.resolveSmartShelf(pick));
    core.live.refresh("pick");
    const drawn = await settled(env, core.shelves.resolveSmartShelf(pick));
    expect(drawn.ids).toEqual(first.ids);
    await core.teardown();
  });
});
