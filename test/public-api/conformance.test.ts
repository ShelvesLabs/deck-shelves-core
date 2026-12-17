// The contract's conformance suite: two reference consumers written against the public contract
// alone, and an integration of the earlier shape, run against the core.
import { afterEach, describe, expect, it } from "vitest";
import { type ActivationOptions, activate } from "../../src/activation";
import { editorChoices } from "../../src/editor/choices";
import { pluginSortOptions } from "../../src/presentation/editor/fields";
import type { LibraryApp } from "../../src/ports";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import type { Stored } from "../../src/settings/values";
import { LOG_START, SESSIONS, startConsumerB } from "../consumers/client-consumer";
import { earlierShape } from "../consumers/earlier-shape";
import { startConsumerA } from "../consumers/global-consumer";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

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

function documentOf(): SettingsDocument {
  return parseSettings({
    schemaVersion: 3,
    shelves: [
      { id: "s-picks", title: "Picks", source: { type: "external", sourceId: "refa.picks" } },
      { id: "s-near", title: "Near", source: { type: "external", sourceId: "refa.near" } },
      // Stored by the plugin's earlier release, on its filter types.
      filter("s-long", { filter: "refa.longGames", options: { hours: 10 } }),
      filter("s-coop", { filter: "refa.coopOnly", negate: true }),
      filter(
        "s-ordered",
        { field: "refalen.hours", operator: "isKnown" },
        { sort: "refa.byLength" },
      ),
      filter(
        "s-scored",
        { field: "refbmeta.score", operator: "greaterThanOrEqual", value: 80 },
        { sort: "refbmeta.score", sortReverse: true },
      ),
      {
        id: "s-union",
        title: "Union",
        source: {
          type: "composite",
          combine: "union",
          sources: [
            { type: "external", sourceId: "refb.trending" },
            { type: "collection", collectionId: "uc-couch" },
          ],
        },
      },
    ],
    smartShelves: [
      { id: "m-short", title: "Short", mode: "refa.short", smartParams: { maxHours: 8 } },
    ],
  }).document;
}

function world(host: ActivationOptions["host"]) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const library = fakeLibrary(APPS, {
    collections: [{ id: "uc-couch", name: "Couch", appIds: [6, 1] }],
  });
  const document = documentOf();
  const refreshed: string[] = [];
  const journal = { records: [], next: 1 };
  const open = () =>
    activate({
      host,
      environment: env,
      library,
      journal,
      contractVersion: "5.0.0",
      document: { current: () => document, subscribe: () => () => {} },
      refreshShelf: (id) => refreshed.push(id),
    });
  // The resolver reads a shelf as stored, loosely; the document types it closely.
  const shelf = (id: string) => document.shelves?.find((s) => s.id === id) as unknown as Stored;
  return { env, open, refreshed, document, shelf };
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
    .filter((id) => id.startsWith("ref"));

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
    expect((await resolve("s-long")).ids).toEqual([2, 3]);
    expect((await resolve("s-coop")).ids).toEqual([1, 3, 5, 6]);
    expect((await resolve("s-ordered")).ids).toEqual([3, 2, 4, 1]);
    const smart = w.document.smartShelves?.[0] as unknown as Stored;
    expect((await settled(w.env, core.shelves.resolveSmartShelf(smart))).ids).toEqual([1, 4]);
    expect(a.shelves.map((s) => s.id)).toContain("s-long");
    expect(a.smartShelves.map((s) => s.id)).toEqual(["m-short"]);
    expect(w.refreshed).toEqual(["s-picks"]);
    expect(w.document.shelves?.find((s) => s.id === "s-long")).toMatchObject({
      source: { filter: { condition: { filter: "refa.longGames", options: { hours: 10 } } } },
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
    expect((await resolve("s-long")).ids).toEqual([2, 3]);
    await core.teardown();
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
      { id: "refa.longGames", label: { name: "Long games" } },
      { id: "refa.coopOnly", label: { name: "refa.coopOnly" } },
    ]);
    const sorts = pluginSortOptions((key) => key, choices.pluginSorts(), "en-US");
    expect(sorts).toContainEqual({ id: "refa.longestFirst", label: "Longest first" });
    await core.teardown();
  });
});

describe("reference consumer B, through the client", () => {
  const added = [
    "deckShelves",
    "addEventListener",
    "removeEventListener",
    "dispatchEvent",
  ] as const;
  afterEach(() => {
    const g = globalThis as Record<PropertyKey, unknown>;
    for (const key of added) delete g[key];
    delete g[QUEUE];
  });

  it("selects and orders by its field, unites its source with a collection, lists its providers and releases them all", async () => {
    const target = new EventTarget();
    const g = globalThis as Record<PropertyKey, unknown>;
    g.addEventListener = target.addEventListener.bind(target);
    g.removeEventListener = target.removeEventListener.bind(target);
    g.dispatchEvent = target.dispatchEvent.bind(target);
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
    expect(w.document.shelves).toHaveLength(7);
    await core.teardown();
  });
});
