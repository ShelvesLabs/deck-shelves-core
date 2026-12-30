// The package's own checker over the reference consumers: what it reports matches what the core
// does with the same integration.
import type { DeckShelvesGlobal, DeckShelvesIntegration } from "@deck-shelves/api";
import { checkIntegration } from "@deck-shelves/api/testing";
import { afterEach, describe, expect, it } from "vitest";
import { startConsumerB } from "../consumers/client-consumer";
import { startClub } from "../consumers/contract-5.0";
import { startConsumerA } from "../consumers/global-consumer";
import { shownWorld } from "../support/shown";

type Holder = { deckShelves?: DeckShelvesGlobal };

// Takes what a consumer hands the global, without mounting it.
function captured(start: (window: Holder) => unknown): DeckShelvesIntegration {
  const kept: DeckShelvesIntegration[] = [];
  const global = { register: (i: DeckShelvesIntegration) => kept.push(i) && (() => {}) };
  const holder = globalThis as Holder;
  holder.deckShelves = global as unknown as DeckShelvesGlobal;
  start(holder);
  delete holder.deckShelves;
  return kept[0] as DeckShelvesIntegration;
}

const CONSUMERS = {
  club: () => captured(startClub),
  "reference-a": () => captured((window) => startConsumerA(window as never)),
  "reference-b": () => captured(startConsumerB),
};

afterEach(() => {
  delete (globalThis as Holder).deckShelves;
});

describe("the package's checker", () => {
  it.each(Object.keys(CONSUMERS))("passes %s", async (name) => {
    const report = await checkIntegration(CONSUMERS[name as keyof typeof CONSUMERS]());
    expect(report.problems).toEqual([]);
    expect(report.registered.length).toBeGreaterThan(0);
  });

  it("names the descriptors the core keeps for the same mount", async () => {
    const integration = CONSUMERS.club();
    const report = await checkIntegration(integration);
    const t = shownWorld();
    t.host.deckShelves?.register(integration);
    await t.settle();
    const kept = [
      ...t.global.getRegisteredSources().map((d) => d.id),
      ...t.global.getRegisteredDataProviders().map((d) => d.id),
    ].filter((id) => id.startsWith("club"));
    expect(report.registered.map((r) => r.split(" ").at(-1))).toEqual(expect.arrayContaining(kept));
  });

  it("reports what the core refuses", async () => {
    const report = await checkIntegration({ name: "late", apiRange: ">=6.0.0", onMount() {} });
    expect(report.problems.map((p) => p.code)).toEqual(["out-of-range"]);
    const t = shownWorld();
    t.host.deckShelves?.register({ name: "late", apiRange: ">=6.0.0", onMount() {} });
    await t.settle();
    expect(t.core.runtime.diagnostics().map((r) => r.state)).toEqual(["refused"]);
  });
});
