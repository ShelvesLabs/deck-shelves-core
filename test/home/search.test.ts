import { describe, expect, it } from "vitest";
import { keyEdit, nameScore, searchable, shelfSearch } from "../../src/home/search";
import type { OverlayFocus } from "../../src/ports";

const NAMES: Record<number, string> = {
  1: "Pony Island",
  2: "Dave the Diver",
  3: "Ghost Game",
  7: "Pokémon Island",
};

function search(doc: Record<string, unknown> = {}, recents: number[] = []) {
  return shelfSearch({
    document: () => doc,
    recentsRow: () => recents,
    name: (appId) => NAMES[appId],
  });
}

describe("the core's search provider", () => {
  it("finds the recents row's games first, then each row's in the order they last published", async () => {
    const s = search({}, [3, 9]);
    s.publish("a", "Alpha", [
      { appId: 1, name: "Pony Island" },
      { appId: 3, name: "Ghost Game" },
    ]);
    s.publish("b", "Bravo", [{ appId: 2, name: "Dave the Diver" }]);
    const ghost = await s.provider.search("ghost", 30);
    expect(ghost.map((h) => [h.id, h.subtitle])).toEqual([["shelves:3", "in shelf: Recents"]]);
    const pony = await s.provider.search("pony", 30);
    expect(pony.map((h) => [h.id, h.title, h.subtitle])).toEqual([
      ["shelves:1", "Pony Island", "in shelf: Alpha"],
    ]);
    // A row that publishes again goes after the others.
    s.unpublish("a");
    s.publish("a", "Alpha", [{ appId: 2, name: "Dave the Diver" }]);
    const dave = await s.provider.search("dave", 30);
    expect(dave.map((h) => h.subtitle)).toEqual(["in shelf: Bravo"]);
  });

  it("leaves the recents row out while the recent games are hidden", async () => {
    const s = search({ hideRecents: true }, [3]);
    expect(await s.provider.search("ghost", 30)).toEqual([]);
  });

  it("finds the games of the shelf the recents row shows, under its title", async () => {
    const s = shelfSearch({
      document: () => ({ hideRecents: true }),
      recentsRow: () => [3],
      recentsShelf: () => ({ title: "Couch", games: [1] }),
      name: (appId) => NAMES[appId],
    });
    const pony = await s.provider.search("pony", 30);
    expect(pony.map((h) => [h.id, h.subtitle])).toEqual([["shelves:1", "in shelf: Couch"]]);
    expect(s.landingOf(pony[0] as never)).toEqual({ recents: true, appId: 1 });
    expect(await s.provider.search("ghost", 30)).toEqual([]);
  });

  it("finds nothing under two characters, and scores by the start, a word, inside and letters in order", async () => {
    const s = search();
    s.publish("a", "A", [
      { appId: 1, name: "Pony Island" },
      { appId: 7, name: "Pokémon Island" },
      { appId: 2, name: "Dave the Diver" },
    ]);
    expect(await s.provider.search("p", 30)).toEqual([]);
    expect(nameScore("Pony Island", "pony")).toBe(1000 - 11);
    expect(nameScore("Pokémon Island", "pokemon")).toBe(1000 - 14);
    expect(nameScore("Dave the Diver", "diver")).toBe(700 - 9);
    expect(nameScore("Daveland", "land")).toBe(500 - 4);
    expect(nameScore("Pony Island", "pnyi")).toBe(100 - 7);
    expect(nameScore("Pony Island", "zz")).toBe(-1);
    const island = await s.provider.search("island", 30);
    expect(island.map((h) => h.appid)).toEqual([1, 7]);
    expect(await s.provider.search("island", 1)).toHaveLength(1);
  });

  it("lands a hit on its card, or on the recents row's tile", async () => {
    const s = search({}, [3]);
    s.publish("a", "A", [{ appId: 1, name: "Pony Island" }]);
    const landed: OverlayFocus[] = [];
    s.subscribe((landing) => landed.push(landing));
    const [pony] = await s.provider.search("pony", 30);
    const [ghost] = await s.provider.search("ghost", 30);
    expect(pony && s.landingOf(pony)).toEqual({ row: "a", appId: 1 });
    pony?.onActivate?.();
    ghost?.onActivate?.();
    expect(landed).toEqual([
      { row: "a", appId: 1 },
      { recents: true, appId: 3 },
    ]);
  });

  it("keeps games without a name, or named by their number, out", () => {
    expect(searchable("App 9")).toBe(false);
    expect(searchable("")).toBe(false);
    expect(searchable("App 9 Deluxe")).toBe(true);
  });
});

describe("a key from the on-screen keyboard", () => {
  it("goes in at the caret and replaces a selection", () => {
    expect(keyEdit("pny", 1, 1, "o")).toEqual({ value: "pony", caret: 2 });
    expect(keyEdit("pxxy", 1, 3, "on")).toEqual({ value: "pony", caret: 3 });
    expect(keyEdit("po", 2, 2, "É")).toEqual({ value: "poÉ", caret: 3 });
    expect(keyEdit("po", 2, 2, " ")).toEqual({ value: "po ", caret: 3 });
  });

  it("erases back and forward, moves the caret and leaves named keys alone", () => {
    expect(keyEdit("pony", 2, 2, "Backspace")).toEqual({ value: "pny", caret: 1 });
    expect(keyEdit("pony", 0, 0, "Backspace")).toEqual({ value: "pony", caret: 0 });
    expect(keyEdit("pony", 1, 3, "Backspace")).toEqual({ value: "py", caret: 1 });
    expect(keyEdit("pony", 1, 1, "Delete")).toEqual({ value: "pny", caret: 1 });
    expect(keyEdit("pony", 2, 2, "ArrowLeft")).toEqual({ value: "pony", caret: 1 });
    expect(keyEdit("pony", 4, 4, "ArrowRight")).toEqual({ value: "pony", caret: 4 });
    expect(keyEdit("pony", 2, 2, "Shift")).toBeNull();
    expect(keyEdit("pony", 2, 2, "")).toBeNull();
  });
});

describe("the rows provider", () => {
  function published() {
    const s = search();
    s.publish("zelda", "Zelda picks", [
      { appId: 1, name: "Pony Island" },
      { appId: 2, name: "Dave the Diver" },
    ]);
    s.publish("indies", "Indies", [{ appId: 3, name: "Ghost Game" }]);
    s.publish("Zelda", "Zelda", [{ appId: 7, name: "Zelda" }]);
    s.publish("empty", "Indies to come", []);
    return s;
  }

  it("finds the rows by their titles, under the game provider's priority", async () => {
    const s = published();
    expect(s.rows.priority).toBeLessThan(s.provider.priority ?? 0);
    const hits = await s.rows.search("indies", 30);
    expect(hits.map((h) => [h.id, h.title])).toEqual([["rows:indies", "Indies"]]);
    expect(await s.rows.search("i", 30)).toEqual([]);
  });

  it("lands on the row's first card and titles the hit in the screens' words", async () => {
    const s = published();
    s.subtitleRows(() => "Prateleira");
    const landed: OverlayFocus[] = [];
    s.subscribe((landing) => landed.push(landing));
    const [zelda] = await s.rows.search("zelda picks", 30);
    expect(zelda?.subtitle).toBe("Prateleira");
    expect(s.landingOf(zelda as never)).toEqual({ row: "zelda", appId: 1 });
    zelda?.onActivate?.();
    expect(landed).toEqual([{ row: "zelda", appId: 1 }]);
  });
});
