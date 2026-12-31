// The contract's conformance suite: two reference consumers written against the public contract
// alone, a plugin written for contract 5.0 and an integration of the earlier shape, all against
// the core.
import { afterEach, describe, expect, it } from "vitest";
import { type ActivationOptions, activate, CONTRACT_VERSION } from "../../src/activation";
import { editorChoices } from "../../src/editor/choices";
import { shelfDraft } from "../../src/editor/shelf-draft";
import { shelfPatch } from "../../src/editor/shelf-save";
import { pluginSortOptions } from "../../src/presentation/editor/fields";
import type { LibraryApp } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import type { Doc, Stored } from "../../src/settings/values";
import { LOG_START, SESSIONS, startConsumerB } from "../consumers/client-consumer";
import { startClub } from "../consumers/contract-5.0";
import { startGuild } from "../consumers/contract-5.1";
import { earlierShape } from "../consumers/earlier-shape";
import { startConsumerA } from "../consumers/global-consumer";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import { counted, external, shelf, shownWorld } from "../support/shown";

const QUEUE = Symbol.for("deck-shelves/pending");

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", installed: true },
  { appId: 2, name: "Birch Hollow", installed: true },
  { appId: 3, name: "Copper Tide", installed: false },
  { appId: 4, name: "Dawn Relay", installed: true },
  { appId: 5, name: "Elm Harbor", installed: true },
  { appId: 6, name: "Fern Lantern", installed: true },
];

const filter = (id: string, condition: unknown, sort = {}) => ({
  id,
  title: id,
  ...sort,
  source: { type: "filter", filter: { condition } },
});

const union = (id: string, source: unknown) => ({
  id,
  title: id,
  source: {
    type: "composite",
    combine: "union",
    sources: [source, { type: "collection", collectionId: "uc-couch" }],
  },
});

function documentOf(): SettingsDocument {
  return parseSettings({
    schemaVersion: 3,
    shelves: [
      { id: "s-picks", title: "Picks", source: { type: "external", sourceId: "refa.picks" } },
      { id: "s-near", title: "Near", source: { type: "external", sourceId: "refa.near" } },
      // Stored by the plugin's earlier release, on its filter types.
      filter("s-top", { filter: "refa.clubTop", options: { places: 2 } }),
      filter("s-coop", { filter: "refa.coopOnly", negate: true }),
      filter("s-ordered", { field: "club.place", operator: "isKnown" }, { sort: "refa.clubOrder" }),
      filter(
        "s-scored",
        { field: "refbmeta.score", operator: "greaterThanOrEqual", value: 80 },
        { sort: "refbmeta.score", sortReverse: true },
      ),
      union("s-union", { type: "external", sourceId: "refb.trending" }),
      union("s-mixed", { type: "external", sourceId: "refa.picks" }),
      {
        id: "s-weekend",
        title: "Weekend",
        limit: 3,
        source: { type: "collection", collectionId: "uc-weekend" },
      },
      { id: "s-club", title: "Club", source: { type: "external", sourceId: "club/top" } },
      filter("s-club-top", { filter: "club.top", options: { places: 3 } }, { sort: "club.order" }),
      { id: "s-guild", title: "Guild", source: { type: "external", sourceId: "guild/picks" } },
      filter("s-guild-top", { filter: "guild.top" }),
    ],
    smartShelves: [
      { id: "m-rest", title: "Rest", mode: "refa.clubRest", smartParams: { from: 3 } },
    ],
  }).document;
}

function world(host: ActivationOptions["host"], contractVersion = CONTRACT_VERSION) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const collections = [
    { id: "uc-couch", name: "Couch", appIds: [6, 1] },
    { id: "uc-weekend", name: "Weekend", appIds: [4, 2, 6, 1] },
  ];
  const library = fakeLibrary(APPS, { collections });
  const document = documentOf();
  const refreshed: string[] = [];
  const journal = { records: [], next: 1 };
  const open = () =>
    activate({
      host,
      environment: env,
      library,
      journal,
      contractVersion,
      document: { current: () => document, subscribe: () => () => {} },
      refreshShelf: (id) => refreshed.push(id),
    });
  // The resolver reads a shelf as stored, loosely; the document types it closely.
  const shelf = (id: string) => document.shelves?.find((s) => s.id === id) as unknown as Stored;
  const shorterWeekend = () => {
    collections[1] = { id: "uc-weekend", name: "Weekend", appIds: [2, 6] };
    library.change();
  };
  return { env, open, refreshed, document, shelf, shorterWeekend };
}

const nonOfficial = (core: ReturnType<typeof activate>) =>
  (
    [
      "source",
      "contextSource",
      "smartSource",
      "orderProvider",
      "dataProvider",
      "historyProvider",
      "statisticsProvider",
      "widgetProvider",
    ] as const
  )
    .flatMap((kind) => core.registry.list(kind))
    .map((d) => d.id)
    .filter((id) => id === "club" || id.startsWith("ref"));

describe("reference consumer A, on the global", () => {
  it("shows its sources, reads stored earlier conditions through its aliases, orders by its provider and comes back after a restart", async () => {
    const host = fakeHost();
    const w = world(host);
    const a = startConsumerA(host);
    let core = w.open();
    const resolve = (id: string, focusedAppid?: number) =>
      settled(w.env, core.shelves.resolveShelf(w.shelf(id), { focusedAppid }));
    expect((await resolve("s-picks")).ids).toEqual([3, 1]);
    expect((await resolve("s-near", 2)).ids).toEqual([2, 4]);
    expect((await resolve("s-top")).ids).toEqual([2, 3]);
    expect((await resolve("s-coop")).ids).toEqual([1, 3, 5, 6]);
    expect((await resolve("s-ordered")).ids).toEqual([3, 2, 4, 1]);
    const smart = w.document.smartShelves?.[0] as unknown as Stored;
    expect((await settled(w.env, core.shelves.resolveSmartShelf(smart))).ids).toEqual([1, 4]);
    expect(a.shelves.map((s) => s.id)).toContain("s-top");
    expect(a.smartShelves.map((s) => s.id)).toEqual(["m-rest"]);
    expect(w.refreshed).toEqual(["s-picks"]);
    expect(w.document.shelves?.find((s) => s.id === "s-top")).toMatchObject({
      source: { filter: { condition: { filter: "refa.clubTop", options: { places: 2 } } } },
    });

    const down = core.teardown();
    await w.env.advance(5_000);
    await down;
    expect(nonOfficial(core)).toEqual([]);
    expect(core.registry.list("source").map((d) => d.id)).not.toContain("refa.picks");
    core = w.open();
    await w.env.advance(0);
    expect(a.heard).toEqual(["ready", "teardown", "ready"]);
    expect(nonOfficial(core)).toContain("refa.picks");
    expect((await resolve("s-top")).ids).toEqual([2, 3]);
    await core.teardown();
  });
});

describe("reference consumer A, at a change of its picks", () => {
  it("resolves again only the shelves on its own plain source, composites included", async () => {
    const host = fakeHost();
    const w = world(host);
    const a = startConsumerA(host);
    const core = w.open();
    host.deckShelves?.api.registerShelfSource({ id: "refb.trending", resolve: () => [5] });
    for (const id of ["s-picks", "s-mixed", "s-union", "s-near"]) core.live.subscribe(id, () => {});
    await w.env.advance(0);
    const resolved = counted(core);
    a.sourcesMoved();
    await w.env.advance(0);
    expect(resolved.sort()).toEqual(["s-mixed", "s-picks"]);
    expect(w.refreshed).toEqual(["s-picks"]);
    await core.teardown();
  });
});

describe("a source with parameters", () => {
  it("resolves with what the editor saved, which the plugin reads off its shelf", async () => {
    const t = shownWorld({ shelves: [shelf("s", external("refa.club"))] });
    startConsumerA(t.host);
    await t.settle();
    const [found] = editorChoices(t.core.registry)
      .sources()
      .filter((s) => s.id === "refa.club");
    expect(found?.parameters?.map((p) => p.type)).toEqual([
      "boolean",
      "number",
      "enum",
      "string",
      "set",
    ]);
    const ctx = { mode: "edit", collections: [], tabs: [], externalSources: [] } as const;
    const saveWith = (externalParams: Doc) => {
      const [stored] = t.global.getShelves() as unknown as Doc[];
      const patch = shelfPatch(
        { ...shelfDraft(stored as Doc, ctx), externalParams },
        {
          highlightPickerOpen: false,
          hiddenPickerOpen: false,
          newShelf: "",
          parametersOf: () => found?.parameters,
        },
      );
      const { shelves } = parseSettings({ shelves: [{ ...stored, ...patch }] }).document;
      t.change({ shelves });
    };
    t.show("s");
    await t.settle();
    expect(t.core.live.current("s")?.ids).toEqual([3, 2, 4, 1]);
    for (const [values, ids] of [
      [{ coop: true }, [2, 4]],
      [{ last: 3 }, [3, 2, 4]],
      [{ order: "worst" }, [1, 4, 2, 3]],
      [{ first: "4" }, [4, 3, 2, 1]],
      [{ skipped: ["1", "4"] }, [2, 4]],
      [{ last: 3, order: "worst", skipped: ["2"] }, [4, 3]],
    ] as const) {
      saveWith({ coop: false, ...values });
      await t.settle();
      expect(t.core.live.current("s")?.ids).toEqual(ids);
      expect(t.global.getShelves()[0]?.source).toEqual({
        ...external("refa.club"),
        params: values,
      });
    }
    await t.core.teardown();
  });
});

describe("an alias's label", () => {
  it("shows the plugin's filter type and sort key by their labels in the editor", async () => {
    const host = fakeHost();
    const w = world(host);
    startConsumerA(host);
    const core = w.open();
    await w.env.advance(0);
    const choices = editorChoices(core.registry);
    expect(choices.pluginFilters()).toEqual([
      { id: "refa.clubTop", label: { name: "Top of the club" } },
      { id: "refa.coopOnly", label: { name: "refa.coopOnly" } },
    ]);
    const sorts = pluginSortOptions((key) => key, choices.pluginSorts(), "en-US");
    expect(sorts).toContainEqual({ id: "refa.lastPlaceFirst", label: "Last place first" });
    await core.teardown();
  });
});

// The lifecycle client talks to the page's own global object.
const ADDED = ["deckShelves", "addEventListener", "removeEventListener", "dispatchEvent"] as const;

function pageEvents() {
  const target = new EventTarget();
  const g = globalThis as Record<PropertyKey, unknown>;
  g.addEventListener = target.addEventListener.bind(target);
  g.removeEventListener = target.removeEventListener.bind(target);
  g.dispatchEvent = target.dispatchEvent.bind(target);
}

afterEach(() => {
  const g = globalThis as Record<PropertyKey, unknown>;
  for (const key of ADDED) delete g[key];
  delete g[QUEUE];
});

describe("reference consumer B, through the client", () => {
  it("selects and orders by its field, unites its source with a collection, lists its providers and releases them all", async () => {
    pageEvents();
    const b = startConsumerB();
    const w = world(globalThis as never);
    const core = w.open();
    await w.env.advance(0);
    const resolve = (id: string) => settled(w.env, core.shelves.resolveShelf(w.shelf(id)));
    expect((await resolve("s-scored")).ids).toEqual([2, 3]);
    expect((await resolve("s-union")).ids).toEqual([5, 6, 2, 1]);
    // The core's own two are listed beside a plugin's, as every registration is.
    expect(b.api?.getRegisteredStatisticsProviders().map((p) => p.id)).toEqual([
      "deck-shelves.library",
      "deck-shelves.shelf-stats",
      "refb.stats",
    ]);
    expect(b.api?.getRegisteredWidgetProviders().map((p) => p.id)).toEqual(["refb.badge"]);
    const histories = b.api?.getRegisteredHistoryProviders() ?? [];
    expect(histories.map((p) => p.id)).toEqual(["deck-shelves.history", "refbplay"]);
    const history = histories[1];
    const october = {
      from: Date.parse("2026-10-01T03:00:00Z"),
      to: Date.parse("2026-11-01T03:00:00Z"),
      timeZone: "America/Sao_Paulo",
      metrics: ["refbplay.sessions"],
      scope: "signed-in",
    } as const;
    expect(await history?.resolve(october, new AbortController().signal)).toMatchObject([
      {
        id: "refbplay.sessions",
        status: "partial",
        value: SESSIONS,
        covered: [{ from: LOG_START, to: october.to }],
      },
    ]);
    expect(w.refreshed).toEqual(["s-scored"]);
    b.cancel();
    await w.env.advance(0);
    expect(nonOfficial(core)).toEqual([]);
    expect((await resolve("s-scored")).ids).toEqual([]);
    await core.teardown();
  });

  it("follows a shelf's result, reads a page of it and none for a shelf not on show", async () => {
    pageEvents();
    const b = startConsumerB();
    const w = world(globalThis as never);
    const core = w.open();
    await w.env.advance(0);
    const row = core.live.current("s-weekend")?.ids ?? [];
    expect(b.followed).toMatchObject([{ ids: row, count: 3, total: 4, complete: false }]);
    expect(b.page?.ids).toEqual(row.slice(1, 3));
    expect(b.unshown).toBeNull();
    w.shorterWeekend();
    await w.env.advance(0);
    expect(b.followed.at(-1)).toMatchObject({ ids: core.live.current("s-weekend")?.ids, total: 2 });
    expect(b.followed.at(-1)?.revision).not.toBe(b.followed[0]?.revision);
    b.cancel();
    await w.env.advance(0);
    expect(core.live.held("s-weekend")).toBeUndefined();
    await core.teardown();
  });
});

describe("a plugin written for contract 5.0", () => {
  it.each(["5.0.0", "5.1.0", "5.2.0"])(
    "mounts and behaves as it did, on a core whose contract is %s",
    async (contractVersion) => {
      pageEvents();
      const club = startClub();
      const w = world(globalThis as never, contractVersion);
      const core = w.open();
      core.live.subscribe("s-club", () => {});
      await w.env.advance(0);
      expect(core.runtime.diagnostics().map((r) => r.state)).toEqual(["mounted"]);
      expect(club.seen).toEqual({ contract: contractVersion });
      expect(core.live.current("s-club")?.ids).toEqual([6, 2]);
      const top = await settled(w.env, core.shelves.resolveShelf(w.shelf("s-club-top")));
      expect(top.ids).toEqual([6]);
      club.setPlace(4, 1);
      await w.env.advance(0);
      expect(core.live.current("s-club")?.ids).toEqual([4, 6, 2]);
      expect(w.refreshed).toEqual(["s-club"]);
      club.cancel();
      await w.env.advance(0);
      expect(club.seen.unmounted).toBe(true);
      expect(core.registry.find("source", "club/top")).toBeUndefined();
      await core.teardown();
    },
  );
});

describe("a plugin written for contract 5.1", () => {
  it.each(["5.1.0", "5.2.0"])(
    "mounts and behaves as it did, on a core whose contract is %s",
    async (contractVersion) => {
      pageEvents();
      const guild = startGuild("s-guild");
      const w = world(globalThis as never, contractVersion);
      const core = w.open();
      await w.env.advance(0);
      expect(core.runtime.diagnostics().map((r) => r.state)).toEqual(["mounted"]);
      expect(core.runtime.global.api.getIntegrations()).toMatchObject([
        { id: "guild", displayName: "guild", status: "ready" },
      ]);
      expect(guild.seen.contract).toBe(contractVersion);
      expect(guild.seen.followed.at(-1)?.ids).toEqual([3, 5]);
      // The declared default holds for a condition that stores none.
      const top = await settled(w.env, core.shelves.resolveShelf(w.shelf("s-guild-top")));
      expect(top.ids).toEqual([3]);
      const { pluginFilters, pluginSorts } = editorChoices(core.registry);
      expect(pluginFilters().map((f) => f.id)).toEqual(["guild.top"]);
      expect(pluginSorts().map((s) => s.id)).toEqual(["guild.rank"]);
      guild.setRank(6, 1);
      await w.env.advance(0);
      expect(guild.seen.followed.at(-1)?.ids).toEqual([3, 6, 5]);
      guild.cancel();
      await w.env.advance(0);
      expect(core.registry.find("source", "guild/picks")).toBeUndefined();
      await core.teardown();
    },
  );
});

describe("an integration of the earlier shape", () => {
  it("is refused whole, through the global and from the queue, and none of its calls run", async () => {
    const host = fakeHost();
    const ran: string[] = [];
    host[QUEUE] = [{ integration: earlierShape(ran) as never }];
    const w = world(host);
    const core = w.open();
    const sourcesBefore = core.registry.list("source").length;
    const fieldsBefore = core.broker.fields().size;
    host.deckShelves?.register(earlierShape(ran) as never);
    await w.env.advance(0);
    expect(ran).toEqual([]);
    expect(core.runtime.diagnostics().map((r) => r.reason)).toEqual(["no-range", "no-range"]);
    expect(core.registry.list("source")).toHaveLength(sourcesBefore);
    expect(core.broker.fields().size).toBe(fieldsBefore);
    expect(w.document.shelves).toHaveLength(13);
    await core.teardown();
  });
});
