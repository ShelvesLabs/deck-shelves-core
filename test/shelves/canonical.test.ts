// The document's two lists as one list of canonical shelves, and the way back to the two lists.
import { describe, expect, it, vi } from "vitest";
import { parseSettings } from "../../src/settings/model";
import type { Stored } from "../../src/settings/values";
import {
  type CanonicalShelf,
  canonicalShelf,
  canonicalShelves,
  requestParts,
  shelfOf,
  storedEntry,
  storedLists,
} from "../../src/shelves/canonical";
import { recordedInput } from "../support/recorded";
import { fixture, settingsInputs } from "../support/reference";

const bothKinds = () => recordedInput<{ document: Stored }>("both-kinds").document;
const byId = (shelves: CanonicalShelf[], id: string) => shelves.filter((s) => s.id === id);

// Documents no editor writes: fields of the other kind, ids both lists hold, a recipe no one
// registers, values of the wrong type.
const ODD = {
  shelves: [
    {
      id: "a",
      source: { type: "tab", tab: "all" },
      mode: "quick_play",
      condition: { filter: "x" },
    },
    { id: "a", title: "Again" },
    { title: "No id" },
    { id: "b", smartParams: 7, refreshIntervalMinutes: "soon", later: [1, { two: 2 }] },
  ],
  smartShelves: [
    { id: "a", mode: "no_such_mode", source: { type: "tab", tab: "all" }, type: "smart" },
    { id: "c", compositeModes: "one", visibleHours: null, visibleDaysOfWeek: "monday" },
    { id: "d" },
  ],
};

const parsed = (raw: unknown) => parseSettings(raw).document as Stored;

const documents = (): [string, Stored][] => [
  ...settingsInputs().map(([name, raw]): [string, Stored] => [name, parsed(raw)]),
  ["profiles", parsed(fixture<{ document: unknown }>("inputs/profiles.json").document)],
  ["both-kinds", bothKinds()],
  ["odd", ODD as unknown as Stored],
];

function frozen<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const inner of Object.values(value)) frozen(inner);
  return Object.freeze(value);
}

describe("the canonical shelves", () => {
  it("are the shelves in their order, then the smart shelves in theirs", () => {
    const doc = bothKinds();
    const shelves = canonicalShelves(doc);
    expect(shelves.map((s) => [s.id, s.stored])).toEqual([
      ...(doc.shelves ?? []).map((s) => [s.id, "shelf"]),
      ...(doc.smartShelves ?? []).map((s) => [s.id, "smart"]),
    ]);
  });

  it("give a smart shelf its recipe as a smart source, and a shelf its own source untouched", () => {
    const doc = bothKinds();
    const shelves = canonicalShelves(doc);
    const [every] = byId(shelves, "m-every");
    const stored = (doc.smartShelves ?? [])[0] as Stored;
    expect(every?.source).toEqual({
      type: "smart",
      mode: "recently_played",
      smartParams: { withinDays: 14 },
      condition: stored.condition,
      compositeModes: ["not_started"],
      compositeCombine: "union",
    });
    expect(byId(shelves, "m-deck")[0]?.source).toEqual({ type: "smart", mode: "on_deck" });
    const [quick] = byId(shelves, "s-quick");
    expect(quick?.source).toBe((doc.shelves ?? [])[2]?.source);
    expect(quick?.source).toEqual({ type: "smart", mode: "quick_play" });
  });

  it("set the interval, the hours and the days from a smart shelf alone", () => {
    const shelves = canonicalShelves(bothKinds());
    const [every] = byId(shelves, "m-every");
    expect(every).toMatchObject({
      refreshIntervalMinutes: 30,
      visibleHours: [{ start: 9, end: 17 }],
      visibleDaysOfWeek: [1, 2, 3, 4, 5],
    });
    expect(Object.keys(every?.fields ?? {})).not.toContain("visibleHours");
    const [hours] = byId(shelves, "s-hours");
    expect(hours).not.toHaveProperty("refreshIntervalMinutes");
    expect(hours).not.toHaveProperty("visibleHours");
    expect(hours).not.toHaveProperty("visibleDaysOfWeek");
    expect(hours?.fields).toMatchObject({
      refreshIntervalMinutes: 5,
      visibleHours: [{ start: 9, end: 12 }],
      visibleDaysOfWeek: [0],
      laterField: { kept: true },
    });
  });

  it("keep every other field as stored, the ones a later version adds too", () => {
    const [every] = byId(canonicalShelves(bothKinds()), "m-every");
    expect(every?.fields).toMatchObject({
      title: "Every field",
      limit: 10,
      sort: ["alphabetical"],
      sortReverse: [false],
      hiddenAppIds: [1002],
      randomHoldHours: 4,
      laterField: "kept",
      updatedAt: 1791000000002,
    });
    expect(every?.fields).not.toHaveProperty("id");
    expect(every?.fields).not.toHaveProperty("mode");
  });

  it("keep both entries of an id the two lists hold, the shelf first", () => {
    const twins = byId(canonicalShelves(bothKinds()), "twin");
    expect(twins.map((s) => s.stored)).toEqual(["shelf", "smart"]);
    expect(twins[0]?.source).toEqual({ type: "builtin", sourceId: "pinned_games" });
    expect(twins[1]?.source).toMatchObject({ type: "smart", mode: "deck_picks" });
  });

  it("are those of one list alone, when asked by its stored kind", () => {
    const doc = bothKinds();
    const all = canonicalShelves(doc);
    expect(canonicalShelves(doc, "shelf")).toEqual(all.filter((s) => s.stored === "shelf"));
    expect(canonicalShelves(doc, "smart")).toEqual(all.filter((s) => s.stored === "smart"));
  });

  it("read a document without lists, and leave out what is not an entry", () => {
    expect(canonicalShelves({})).toEqual([]);
    const doc = { shelves: [null, "x", { id: "a" }], smartShelves: "none" } as unknown as Stored;
    expect(canonicalShelves(doc).map((s) => s.id)).toEqual(["a"]);
  });
});

describe("the way back to the two lists", () => {
  it.each(documents())("gives %s its two lists again, field for field", (_name, doc) => {
    const lists = storedLists(canonicalShelves(doc));
    expect(lists.shelves).toEqual(doc.shelves ?? []);
    expect(lists.smartShelves).toEqual(doc.smartShelves ?? []);
    expect(JSON.parse(JSON.stringify(lists.shelves))).toEqual(
      JSON.parse(JSON.stringify(doc.shelves ?? [])),
    );
    expect(lists.shelves.map((s) => Object.keys(s).sort())).toEqual(
      (doc.shelves ?? []).map((s) => Object.keys(s).sort()),
    );
    expect(lists.smartShelves.map((s) => Object.keys(s).sort())).toEqual(
      (doc.smartShelves ?? []).map((s) => Object.keys(s).sort()),
    );
  });

  it.each(documents())("gives %s the same canonical shelves once more", (_name, doc) => {
    const once = canonicalShelves(doc);
    expect(canonicalShelves(storedLists(once))).toEqual(once);
  });

  it("reads no clock and changes nothing it is given", () => {
    const now = vi.spyOn(Date, "now");
    const doc = frozen(structuredClone(bothKinds()));
    const shelves = frozen(canonicalShelves(doc));
    storedLists(shelves);
    expect(now).not.toHaveBeenCalled();
    expect(doc).toEqual(bothKinds());
    now.mockRestore();
  });

  it("builds each entry from the canonical shelf's fields", () => {
    const [smart] = canonicalShelves({ smartShelves: [{ id: "m", mode: "on_deck", limit: 5 }] });
    const changed: CanonicalShelf = {
      ...(smart as CanonicalShelf),
      source: { type: "smart", mode: "quick_play", smartParams: { maxMinutes: 20 } },
      refreshIntervalMinutes: 15,
      fields: { limit: 8, title: "Quick" },
    };
    expect(storedEntry(changed)).toEqual({
      id: "m",
      limit: 8,
      title: "Quick",
      mode: "quick_play",
      smartParams: { maxMinutes: 20 },
      refreshIntervalMinutes: 15,
    });
    const shelf = canonicalShelf({ id: "s", source: { type: "tab", tab: "all" } }, "shelf");
    const moved = { ...shelf, source: { type: "collection", collectionId: "c1" } };
    expect(storedEntry(moved)).toEqual({
      id: "s",
      source: { type: "collection", collectionId: "c1" },
    });
  });

  it("converts one entry as the list does, a Surprise Me row's too", () => {
    const row = { id: "surprise_on_deck", mode: "on_deck", limit: 20, enabled: true };
    expect(canonicalShelf(row, "smart")).toEqual({
      id: "surprise_on_deck",
      stored: "smart",
      source: { type: "smart", mode: "on_deck" },
      fields: { limit: 20, enabled: true },
    });
    expect(storedEntry(canonicalShelf(row, "smart"))).toEqual(row);
  });
});

describe("the shelf an id means", () => {
  it("is the shelf before a smart shelf of the same id", () => {
    const doc = bothKinds();
    expect(shelfOf(doc, "twin")).toEqual(byId(canonicalShelves(doc), "twin")[0]);
    expect(shelfOf(doc, "twin")?.stored).toBe("shelf");
    expect(shelfOf({ smartShelves: doc.smartShelves }, "twin")?.stored).toBe("smart");
    expect(shelfOf(doc, "m-deck")).toEqual(byId(canonicalShelves(doc), "m-deck")[0]);
  });

  it("is the one a list stores, when asked by its stored kind", () => {
    const doc = bothKinds();
    expect(shelfOf(doc, "twin", "smart")).toEqual(byId(canonicalShelves(doc), "twin")[1]);
    expect(shelfOf(doc, "twin", "shelf")?.stored).toBe("shelf");
    expect(shelfOf(doc, "m-deck", "shelf")).toBeUndefined();
  });

  it("is none for an id the document lacks, or a document without shelves", () => {
    expect(shelfOf(bothKinds(), "missing")).toBeUndefined();
    expect(shelfOf({}, "twin")).toBeUndefined();
  });
});

describe("what a request is made from", () => {
  it("is a shelf's fields under its id, and its own source", () => {
    const doc = bothKinds();
    const stored = (doc.shelves ?? [])[1] as Stored;
    const { shelf, source } = requestParts(shelfOf(doc, "s-played") as CanonicalShelf);
    expect(source).toBe(stored.source);
    expect({ ...shelf, source }).toEqual(stored);
  });

  it("gives a smart shelf's source its sort and its interval", () => {
    const { shelf, source } = requestParts(shelfOf(bothKinds(), "m-every") as CanonicalShelf);
    expect(source).toMatchObject({
      type: "smart",
      mode: "recently_played",
      compositeModes: ["not_started"],
      sort: ["alphabetical"],
      refreshIntervalMinutes: 30,
    });
    expect(shelf).toMatchObject({ id: "m-every", limit: 10, sort: ["alphabetical"] });
    expect(shelf).not.toHaveProperty("mode");
  });

  it("leaves a shelf's smart source as stored, whatever the shelf's own entry says", () => {
    const entry = {
      id: "s",
      sort: ["playtime"],
      refreshIntervalMinutes: 5,
      source: { type: "smart", mode: "quick_play" },
    };
    const { source } = requestParts(canonicalShelf(entry, "shelf"));
    expect(source).toEqual({ type: "smart", mode: "quick_play" });
  });
});
