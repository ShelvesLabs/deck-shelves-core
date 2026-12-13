import { describe, expect, it } from "vitest";
import { shareBundle, shareDraft, sharePackage } from "../../src/sharing/package";
import type { Doc } from "../../src/settings/values";

const names = {
  collection: (id: string) => (id === "c1" ? "Couch" : undefined),
  provider: (ref: { kind: string; id: string }) => (ref.id === "acme.list" ? "Acme" : undefined),
};
const pack = (state: Doc, gameLists = true) =>
  sharePackage(
    { deckShelvesSnapshot: 1, state, options: { gameLists } },
    { schemaVersion: 3, pluginVersion: "3.5.0", names },
  );
const all = (...conditions: Doc[]) => ({ match: "all", conditions });

describe("a share package", () => {
  it("holds its own keys, the collections by name and the plugins by display name", () => {
    const share = pack({
      shelves: [
        { id: "a", title: "A", source: { type: "collection", collectionId: "c1" } },
        { id: "b", title: "B", source: { type: "external", sourceId: "acme.list" } },
      ],
    });
    expect(Object.keys(share).sort()).toEqual([
      "collections",
      "deckShelvesShare",
      "items",
      "leftOut",
      "pluginVersion",
      "providers",
      "schemaVersion",
    ]);
    expect(share.deckShelvesShare).toBe(1);
    expect(share.collections).toEqual({ c1: "Couch" });
    expect(share.providers).toEqual({ "acme.list": "Acme" });
    expect(Object.keys(share.items)).toEqual(["shelves"]);
  });

  it("drops every clock and keeps the sender's ids", () => {
    const share = pack({
      shelves: [{ id: "a", title: "A", updatedAt: 5 }],
      savedFilters: [{ id: "f", name: "F", updatedAt: 6 }],
    });
    expect(share.items.shelves).toEqual([{ id: "a", title: "A" }]);
    expect(share.items.savedFilters).toEqual([{ id: "f", name: "F" }]);
  });

  it("always leaves out hidden games, accounts, addresses, folders and card images", () => {
    const shelf = {
      id: "a",
      title: "A",
      hiddenAppIds: [10, 11],
      source: {
        type: "filter",
        filter: {
          condition: all(
            { filter: "friends", options: { friends: ["76561190000000001"], min: 1 } },
            { filter: "libraryLocation", options: { libraryIds: ["1"], category: "sd" } },
            { filter: "libraryLocation", options: { libraryIds: ["2"] } },
            { filter: "installed" },
          ),
        },
      },
      visibility: {
        mode: "any",
        rules: [
          { kind: "bluetoothConnected", mac: "AA:BB:CC:DD:EE:01" },
          { kind: "libraryAvailable", libraryId: 5, category: "external" },
          { kind: "libraryAvailable", libraryId: 6 },
        ],
      },
      syntheticCards: [{ position: 1, image: "/home/deck/card.png", text: "Hi" }],
    };
    const share = pack({ shelves: [shelf] });
    const [item] = share.items.shelves ?? [];
    expect(item).not.toHaveProperty("hiddenAppIds");
    expect(item?.source).toMatchObject({
      filter: {
        condition: all(
          { filter: "libraryLocation", options: { category: "sd" } },
          { filter: "installed" },
        ),
      },
    });
    expect(item?.visibility).toEqual({
      mode: "any",
      rules: [{ kind: "libraryAvailable", category: "external" }],
    });
    expect(item?.syntheticCards).toEqual([{ position: 1, text: "Hi" }]);
    expect(share.leftOut.a?.sort()).toEqual(
      ["bluetooth", "card_image", "friends", "hidden", "library"].sort(),
    );
  });

  it("keeps the game lists with their counts, or drops them when left out", () => {
    const shelf = {
      id: "a",
      title: "A",
      manualOrder: Array.from({ length: 12 }, (_, i) => i + 1),
      highlightedAppIds: [3],
      source: {
        type: "filter",
        filter: { condition: all({ filter: "appIdList", options: { appIds: [7, 8] } }) },
      },
    };
    expect(shareDraft({ shelves: [shelf] }, true)[0]?.games).toBe(15);
    const kept = pack({ shelves: [shelf] });
    expect(kept.items.shelves?.[0]?.manualOrder).toHaveLength(12);
    expect(kept.leftOut).toEqual({});
    const dropped = pack({ shelves: [shelf] }, false);
    expect(dropped.items.shelves?.[0]).not.toHaveProperty("manualOrder");
    expect(dropped.items.shelves?.[0]).not.toHaveProperty("highlightedAppIds");
    expect(dropped.items.shelves?.[0]?.source).toEqual({
      type: "filter",
      filter: { condition: all() },
    });
    expect(dropped.leftOut).toEqual({ a: ["game_lists"] });
  });

  it("names no clock, path, account or device, and keeps hours and dates", () => {
    const doc = {
      deviceId: "00000000000000aa",
      shelves: [
        {
          id: "a",
          title: "A",
          updatedAt: 9,
          syntheticCards: [{ image: "/home/deck/a.png" }],
          visibility: { mode: "all", rules: [{ kind: "timeRange", start: 19, end: 23 }] },
        },
      ],
    };
    const text = JSON.stringify(
      pack(shareBundle(doc, [{ kind: "shelves", id: "a" }], true).state as Doc),
    );
    for (const word of ["updatedAt", "/home/deck", "deviceId", "createdAt"])
      expect(text).not.toContain(word);
    expect(text).toContain('"start":19');
  });

  it("lists every item for the share dialog, or the chosen ones", () => {
    const doc = {
      shelves: [{ id: "a", title: "A" }],
      smartShelves: [{ id: "s", title: "S", mode: "quick_play" }],
      savedFilters: [{ id: "f", name: "F" }],
      savedSmartFilters: [{ id: "g", name: "G", mode: "custom" }],
    };
    expect(shareDraft(doc, true).map((i) => `${i.kind}:${i.title}`)).toEqual([
      "shelves:A",
      "smartShelves:S",
      "savedFilters:F",
      "savedSmartFilters:G",
    ]);
    expect(shareDraft(doc, true, [{ kind: "savedFilters", id: "f" }]).map((i) => i.id)).toEqual([
      "f",
    ]);
  });
});
