// What the contracts after 5.0 add: the capabilities, who registered each listed descriptor, texts
// a plugin takes back, an integration's status and shown name, a field only an alias reads and why
// a game is on a shelf.
import type { DataProviderDescriptor, DeckShelvesPublicAPI } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { editorChoices } from "../../src/editor/choices";
import { OFFICIAL_SEMANTICS } from "../../src/rewind/edition";
import { collection, shelf, shownWorld } from "../support/shown";

const ranks: DataProviderDescriptor = {
  id: "club",
  displayName: "Club",
  fields: [
    {
      id: "club.rank",
      scope: "game",
      type: "number",
      displayName: "Rank",
      uses: ["filter"],
      dependsOnAccount: false,
    },
  ],
  resolve: async (query) => ({
    cells: Object.fromEntries(
      query.entities.map((id) => [id, { "club.rank": { known: true, value: Number(id) } }]),
    ),
    complete: true,
  }),
};

const ranked = {
  type: "filter",
  filter: { condition: { field: "club.rank", operator: "greaterThan", value: 1 } },
};

describe("the capabilities read", () => {
  it("tells what Deck Shelves uses, what it only lists, and the recap's semantics", () => {
    const t = shownWorld();
    const { api } = t.mount("club");
    const read = api.getCapabilities();
    expect(read.contractVersion).toBe(api.getEnvironment().contractVersion);
    expect(read.providers).toMatchObject({
      dataProvider: "used",
      statisticsProvider: "used",
      widgetProvider: "listed",
      badgeProvider: "used",
      recommendationProvider: "used",
    });
    expect(read.features).toMatchObject({
      statisticsChanges: true,
      filterOptions: true,
      widgetData: false,
      recommendationProvenance: true,
    });
    expect(read.semantics).toEqual([...OFFICIAL_SEMANTICS]);
    (read.semantics as string[]).length = 0;
    expect(api.getCapabilities().semantics).toHaveLength(OFFICIAL_SEMANTICS.length);
  });
});

describe("the lists", () => {
  it("tell who registered each descriptor, on a copy that keeps its calls", () => {
    const t = shownWorld();
    class Picks {
      readonly id = "club.picks";
      resolve() {
        return [1];
      }
    }
    const picks = new Picks();
    const { api } = t.mount("club", (mounted) => mounted.registerShelfSource(picks));
    t.global.registerShelfSource({ id: "loose", resolve: () => [] });
    const listed = api.getRegisteredSources();
    const mine = listed.find((d) => d.id === "club.picks");
    expect(mine?.owner).toBe("club");
    expect(mine?.resolve(1)).toEqual([1]);
    expect(picks).not.toHaveProperty("owner");
    expect(api.getRegisteredSources()).toContain(mine);
    expect(listed.find((d) => d.id === "loose")?.owner).toBeUndefined();
    expect(api.getRegisteredSearchProviders().every((d) => d.owner === "deck-shelves")).toBe(true);
  });

  it("keep and list badge providers, released with their mount", async () => {
    const t = shownWorld();
    const badges = { id: "club", displayName: "Club", resolve: async () => [] };
    const { api, cancel } = t.mount("club", (mounted) => mounted.registerBadgeProvider(badges));
    expect(api.getRegisteredBadgeProviders().map((d) => [d.id, d.owner])).toEqual([
      ["club", "club"],
    ]);
    cancel();
    await t.settle();
    expect(t.global.getRegisteredBadgeProviders()).toEqual([]);
  });
});

describe("the translations", () => {
  it("go when their cancel is called or their mount ends", async () => {
    const t = shownWorld();
    const { api, cancel } = t.mount("club", (mounted) => {
      mounted.registerTranslations("en", { "club.title": "Club", "club.more": "More" });
    });
    const stop = api.registerTranslations("en", { "club.title": "Later" });
    expect(t.core.texts.find("en", "club.title")).toBe("Club");
    stop();
    stop();
    expect(t.core.texts.find("en", "club.more")).toBe("More");
    cancel();
    await t.settle();
    expect(t.core.texts.find("en", "club.title")).toBeUndefined();
  });

  it("let a later text stand once the first one is taken back", () => {
    const t = shownWorld();
    const first = t.global.registerTranslations("pt-BR", { "club.title": "Clube" });
    t.global.registerTranslations("pt", { "club.title": "Clube (pt)" });
    first();
    expect(t.core.texts.find("pt-BR", "club.title")).toBe("Clube (pt)");
  });
});

describe("the integration status", () => {
  it("is ready while mounted, failing after a failed mount and absent once canceled", async () => {
    const t = shownWorld();
    const { cancel } = t.mount("club");
    t.mount("broken", () => {
      throw new Error("no");
    });
    await t.settle();
    const status = () =>
      Object.fromEntries(t.global.getIntegrations().map((i) => [i.id, i.status]));
    expect(status()).toEqual({ club: "ready", broken: "failing" });
    cancel();
    await t.settle();
    expect(status()).toEqual({ club: "absent", broken: "failing" });
  });
});

describe("the integration's shown name", () => {
  const RANGE = ">=5.0.0-0 <6.0.0";

  it("is its text in the language, else its displayName, else its name", () => {
    const t = shownWorld();
    const register = (name: string, displayName?: unknown) =>
      t.host.deckShelves?.register({
        name,
        displayName: displayName as string,
        apiRange: RANGE,
        onMount(api) {
          if (name === "told") api.registerTranslations("en", { integration_told: "Told" });
        },
      });
    register("plain");
    register("club", "Game club");
    register("told", "Never shown");
    register("empty", "");
    register("odd", 5);
    const shown = () => t.global.getIntegrations().map((i) => [i.id, i.displayName]);
    expect(shown()).toEqual([
      ["plain", "plain"],
      ["club", "Game club"],
      ["told", "Told"],
      ["empty", "empty"],
      ["odd", "odd"],
    ]);
  });

  it("is the one of the registration that stands, whatever a refused one says", async () => {
    const t = shownWorld();
    const register = (displayName: string) =>
      t.host.deckShelves?.register({ name: "club", displayName, apiRange: RANGE, onMount() {} });
    const cancel = register("Game club");
    register("Another club");
    const club = () => t.global.getIntegrations().find((i) => i.id === "club");
    expect(club()).toMatchObject({ displayName: "Game club", installed: true, status: "ready" });
    cancel?.();
    await t.settle();
    expect(club()).toMatchObject({ installed: false, status: "absent" });
  });
});

describe("a field without a use", () => {
  it("orders through the alias that reads it, and no editor offers it", async () => {
    const [rank] = ranks.fields;
    const sorted = shelf("sorted", collection(), { sort: "club.order", sortReverse: false });
    const t = shownWorld({ shelves: [sorted] });
    t.mount("club", (api) =>
      api.registerDataProvider({
        ...ranks,
        fields: [{ ...rank, uses: [] }] as DataProviderDescriptor["fields"],
        aliases: [{ sortKey: "club.order", parts: [{ field: "club.rank", descending: true }] }],
      }),
    );
    t.show("sorted");
    await t.settle();
    expect(t.core.live.current("sorted")?.ids).toEqual([2, 1]);
    const choices = editorChoices(t.core.registry);
    expect(choices.conditionFields().map((f) => f.id)).not.toContain("club.rank");
    expect(choices.pluginSorts().map((s) => s.id)).toEqual(["club.order"]);
  });
});

describe("the explanation of a game on a shelf", () => {
  const world = () =>
    shownWorld({
      shelves: [shelf("picks", collection(), { hiddenAppIds: [2] }), shelf("ranked", ranked)],
    });

  it("tells the stages a game met, and where it stands when shown", async () => {
    const t = world();
    const { api } = t.mount("club");
    const shown = api.explainShelfGame("picks", 1);
    const hidden = api.explainShelfGame("picks", 2);
    const outside = api.explainShelfGame("picks", 3);
    await t.settle();
    expect(await shown).toMatchObject({ shelfId: "picks", appid: 1, included: true, position: 0 });
    const hiddenStages = (await hidden)?.stages ?? [];
    expect(hiddenStages.at(-1)).toEqual({ stage: "hidden", kept: false });
    expect((await outside)?.included).toBe(false);
    expect((await outside)?.stages.find((s) => !s.kept)?.stage).toBe("source");
  });

  it("tells the conditions a stage read, with each answer", async () => {
    const t = world();
    const { api } = t.mount("club", (mounted) => mounted.registerDataProvider(ranks));
    const low = api.explainShelfGame("ranked", 1);
    await t.settle();
    const condition = (await low)?.stages.find((s) => s.stage === "condition");
    expect(condition).toEqual({
      stage: "condition",
      kept: false,
      checks: [{ field: "club.rank", operator: "greaterThan", answer: false }],
    });
  });

  it("answers none for an unknown shelf, an ended mount or an integration off", async () => {
    const t = world();
    const { api, cancel } = t.mount("club");
    expect(await api.explainShelfGame("nobody", 1)).toBeNull();
    t.change({ integrationsEnabled: { club: false } });
    expect(await api.explainShelfGame("picks", 1)).toBeNull();
    cancel();
    await t.settle();
    expect(await api.explainShelfGame("picks", 1)).toBeNull();
  });

  it("answers none once its signal is aborted while the shelf resolves", async () => {
    const t = world();
    const { api } = t.mount("club");
    const stop = new AbortController();
    const asked = api.explainShelfGame("picks", 1, stop.signal);
    stop.abort();
    await t.settle();
    expect(await asked).toBeNull();
  });

  it("draws and keeps nothing", async () => {
    const t = world();
    const { api } = t.mount("club");
    const asked = api.explainShelfGame("picks", 1);
    await t.settle();
    await asked;
    expect(api.getShelfResult("picks")).toBeNull();
  });
});

describe("the mount's view of 5.1", () => {
  it("answers the new reads empty once the mount ended", async () => {
    const t = shownWorld();
    let kept: DeckShelvesPublicAPI | undefined;
    const { cancel } = t.mount("club", (api) => {
      kept = api;
    });
    cancel();
    await t.settle();
    expect(kept?.registerTranslations("en", { "club.a": "A" })).toBeTypeOf("function");
    expect(kept?.getRegisteredBadgeProviders()).toEqual([]);
    expect(kept?.getCapabilities().contractVersion).toBeTypeOf("string");
    await expect(kept?.explainShelfGame("picks", 1)).resolves.toBeNull();
    expect(t.core.texts.find("en", "club.a")).toBeUndefined();
  });
});
