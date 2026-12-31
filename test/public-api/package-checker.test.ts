// The package's own checker over the reference consumers: what it reports matches what the core
// does with the same integration.
import type {
  DataProviderDescriptor,
  DeckShelvesGlobal,
  DeckShelvesIntegration,
  DeckShelvesPublicAPI,
  ExternalShelfSourceDescriptor,
} from "@deck-shelves/api";
import { checkIntegration } from "@deck-shelves/api/testing";
import { afterEach, describe, expect, it } from "vitest";
import { startConsumerB } from "../consumers/client-consumer";
import { startClub } from "../consumers/contract-5.0";
import { startGuild } from "../consumers/contract-5.1";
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
  guild: () => captured(() => startGuild("s")),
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

describe("a descriptor the core refuses for what it declares", () => {
  const place = {
    id: "club.place",
    scope: "game",
    type: "number",
    displayName: "Place",
    uses: ["sort"],
    dependsOnAccount: false,
  };
  const known = { field: "club.place", operator: "isKnown" };
  const option = { name: "n", label: "N", type: "number", min: 1, max: 5, step: 1, default: 2 };

  const provider =
    (over: object) =>
    (api: DeckShelvesPublicAPI): void => {
      const d = { id: "club", displayName: "Club", fields: [place], resolve: async () => ({}) };
      api.registerDataProvider({ ...d, ...over } as unknown as DataProviderDescriptor);
    };
  const field = (over: object) => provider({ fields: [{ ...place, ...over }] });
  const alias = (over: object) =>
    provider({ aliases: [{ filterType: "club.top", condition: known, ...over }] });
  const source =
    (...parameters: unknown[]) =>
    (api: DeckShelvesPublicAPI): void => {
      const d = { id: "club/picks", parameters, resolve: () => [] };
      api.registerShelfSource(d as unknown as ExternalShelfSourceDescriptor);
    };
  const parameter = (over: object) => source({ ...option, ...over });

  const REFUSED: Readonly<Record<string, (api: DeckShelvesPublicAPI) => void>> = {
    invalid: provider({ fields: "club.place" }),
    "field-repeated": provider({ fields: [place, place] }),
    "field-scope": field({ scope: "shelf" }),
    "field-type": field({ type: "money" }),
    "field-enum-values": field({ type: "enum", values: [] }),
    "field-duration-unit": field({ type: "duration" }),
    "field-uses": field({ uses: ["shelf"] }),
    "alias-invalid": alias({ condition: {} }),
    "alias-field": alias({ condition: { ...known, field: "game.name" } }),
    "parameter-list": alias({ options: "n" }),
    "parameter-count": source(
      ...Array.from({ length: 17 }, (_, i) => ({ ...option, name: `${i}` })),
    ),
    "parameter-invalid": source(null),
    "parameter-name": parameter({ name: "" }),
    "parameter-repeated": source(option, option),
    "parameter-type": parameter({ type: "money" }),
    "parameter-range": parameter({ min: 5 }),
    "parameter-step": parameter({ step: 0 }),
    "parameter-values": parameter({ type: "set", values: ["a", "a"] }),
    "parameter-length": parameter({ type: "string", maxLength: 0 }),
    "parameter-default": alias({ options: [{ ...option, default: 9 }] }),
  };

  async function reported(onMount: (api: DeckShelvesPublicAPI) => void) {
    const club = { name: "club", apiRange: ">=5.0.0 <6.0.0", onMount };
    const { problems } = await checkIntegration(club, { contractVersion: "5.2.0" });
    return problems.map((p) => [p.code, p.message.split(": ")[1]?.split(" ")[0]]);
  }

  it.each(Object.keys(REFUSED))("is reported with the core's own reason: %s", async (reason) => {
    const register = REFUSED[reason] as (api: DeckShelvesPublicAPI) => void;
    const t = shownWorld();
    t.mount("club", register);
    expect(t.core.registry.refusals().map((r) => r.reason)).toEqual([reason]);
    expect(await reported(register)).toEqual([["refused", reason]]);
  });

  it.each([{}, 5, "club.top", false])(
    "is reported for aliases that are no list: %o",
    async (aliases) => {
      const refusals = (onMount: (api: DeckShelvesPublicAPI) => void) => {
        const t = shownWorld();
        t.mount("club", onMount);
        return t.core.registry.refusals().map((r) => r.reason);
      };
      const alone = provider({ aliases });
      expect(refusals(alone)).toEqual(["alias-invalid"]);
      expect(await reported(alone)).toEqual([["refused", "alias-invalid"]]);
      // The core stops at the field; the checker lists the aliases after it.
      const withField = provider({ aliases, fields: [{ ...place, type: "money" }] });
      expect(refusals(withField)).toEqual(["field-type"]);
      expect(await reported(withField)).toEqual([
        ["refused", "field-type"],
        ["refused", "alias-invalid"],
      ]);
    },
  );

  const other = { field: "game.name", operator: "isKnown" };
  const order = { sortKey: "club.order", parts: [{ field: "club.place" }] };

  it.each([
    [
      "a field without a use and an unlisted alias",
      { fields: [{ ...place, uses: [] }], aliases: [{ ...order, listed: false }] },
    ],
    ["aliases that are null", { aliases: null }],
    ["a member a sort key does not read", { aliases: [{ ...order, condition: other }] }],
    [
      "a member a filter type does not read",
      { aliases: [{ filterType: "club.top", condition: known, parts: [other] }] },
    ],
    [
      "a member a field condition does not read",
      { aliases: [{ filterType: "club.top", condition: { ...known, conditions: [other] } }] },
    ],
  ])("is not reported for what the core takes: %s", async (_, over) => {
    const taken = provider(over);
    const t = shownWorld();
    t.mount("club", taken);
    expect(t.core.registry.refusals()).toEqual([]);
    expect(await reported(taken)).toEqual([]);
  });
});
