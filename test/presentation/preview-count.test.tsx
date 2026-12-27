// @vitest-environment jsdom
// The editor's count line: no more than the preview knows of the draft's games.
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { type Edited, editShelf, text } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";

const APPS = games(800, (i) => ({ installed: i < 300 }));
const ids = (count: number) => APPS.slice(0, count).map((app) => app.appId);
const library = () =>
  fakeLibrary(APPS, {
    collections: [
      { id: "all", name: "All", appIds: ids(800) },
      { id: "few", name: "Few", appIds: ids(12) },
    ],
  });

const collection = (id: string) => ({ type: "collection", collectionId: id });
const plugin = (gives: number) => ({ type: "external", sourceId: `acme.${gives}` });
const installed = { match: "all", conditions: [{ filter: "installed" }] };
const nothing = {
  match: "all",
  conditions: [{ filter: "installed", negate: true }, ...installed.conditions],
};

// A plugin whose source `acme.<n>` gives at most n of the games asked, and whose recipe gives all.
const register: Edited["before"] = (p) => {
  p.start.activation?.runtime.global.register({
    name: "acme",
    apiRange: ">=5.0.0-0 <6.0.0",
    onMount(api) {
      for (const gives of [120, 800]) {
        const resolve = (limit: number) => ids(Math.min(gives, limit));
        api.registerShelfSource({ id: `acme.${gives}`, resolve });
      }
      api.registerSmartShelfSource({ id: "acme.recipe", resolve: ids });
    },
  });
};

async function lineOf(entry: Doc, more: Partial<Edited> = {}) {
  const p = await editShelf(
    { id: "d", title: "D", enabled: false, limit: 20, ...entry },
    { library: library(), before: register, ...more },
  );
  const line = p.count();
  const note = p.dialog().textContent?.includes(text("preview_missing_data"));
  const warned = p.dialog().querySelector(".ds-editor-count")?.getAttribute("data-ds-empty");
  await p.close();
  return { line, note, warned };
}

const found = (count: number) => text("preview_count", { count });
const loaded = (count: number) => text("preview_count_loaded", { count });
const more = (count: number) => text("preview_count_more", { count });

describe("the count line of a draft", () => {
  it.each<[string, Doc, string]>([
    ["a collection's whole total", collection("all"), found(800)],
    ["a small collection", collection("few"), found(12)],
    ["a plugin's source with fewer games than asked", plugin(120), found(120)],
    ["a plugin's source that gave every game asked", plugin(800), more(500)],
    [
      "that source with games left out by a filter",
      { ...plugin(800), childFilter: installed },
      loaded(300),
    ],
    [
      "a composite with a child that gave every game asked",
      { type: "composite", combine: "intersection", sources: [plugin(800), collection("few")] },
      loaded(12),
    ],
  ])("tells %s", async (_, source, line) => {
    expect((await lineOf({ source })).line).toBe(line);
  });

  it("tells only what is loaded of an outdated record or of none", async () => {
    const source = { type: "wishlist" };
    const old = { "online-wishlist-v1": [72, [40, 41]] } as const;
    const outdated = await lineOf({ source }, { records: old });
    expect(outdated).toEqual({ line: loaded(2), note: false, warned: null });
    const none = await lineOf({ source });
    expect(none).toEqual({ line: loaded(0), note: true, warned: null });
    const fresh = await lineOf({ source }, { records: { "online-wishlist-v1": [1, [40, 41]] } });
    expect(fresh.line).toBe(found(2));
  });

  it("warns when nothing matches", async () => {
    const source = { type: "filter", filter: { condition: nothing } };
    const { line, warned } = await lineOf({ source });
    expect(line).toBe(`⚠️ ${text("preview_empty")}`);
    expect(warned).toBe("true");
  });

  it("tells the games of a recipe cut at what it was asked for", async () => {
    const recipe = { mode: "acme.recipe", source: undefined };
    expect((await lineOf(recipe, { smart: true })).line).toBe(more(500));
    const narrowed = { ...recipe, limit: 20, condition: installed };
    expect((await lineOf(narrowed, { smart: true })).line).toBe(found(300));
  });
});
