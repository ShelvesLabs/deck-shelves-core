// The values of a plugin's source in the draft: carried from the stored shelf, started over on
// another source, and written by a save only where they differ from their defaults.
import type { ShelfSourceParameter } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import {
  type ShelfDraft,
  shelfDraft,
  withChildValue,
  withExternal,
  withSourceType,
} from "../../src/editor/shelf-draft";
import { shelfPatch } from "../../src/editor/shelf-save";
import type { Doc } from "../../src/settings/values";
import { ctx, registrations, shelfOf } from "./support";

const PARAMETERS: readonly ShelfSourceParameter[] = [
  { name: "solo", label: "Solo", type: "boolean", default: true },
  { name: "few", label: "Few", type: "number", min: 0, max: 10, step: 1, default: 3 },
  { name: "kinds", label: "Kinds", type: "set", values: ["a", "b", "c"], default: ["b", "a"] },
];
const parametersOf = (id: string) => (id === "acme.picks" ? PARAMETERS : undefined);

const on = (params?: Doc, more: Doc = {}) => ({
  type: "external",
  sourceId: "acme.picks",
  ...more,
  ...(params ? { params } : {}),
});
const tab = { type: "tab", tab: "all" };
const union = (...sources: Doc[]) => ({ type: "composite", combine: "union", sources });
const load = (source: Doc) => shelfDraft(shelfOf(source), ctx);
const save = (draft: ShelfDraft, plugin = true) =>
  shelfPatch(draft, {
    highlightPickerOpen: false,
    hiddenPickerOpen: false,
    newShelf: "New shelf",
    ...(plugin ? { parametersOf } : {}),
  }).source;

describe("the values a save writes", () => {
  it("are the ones that differ from their defaults, a set's in any order", () => {
    const same = { solo: true, few: 3, kinds: ["a", "b"] };
    expect(save(load(on(same)))).toEqual(on());
    expect(save(load(on({ ...same, solo: false })))).toEqual(on({ solo: false }));
    expect(save(load(on({ kinds: ["z", "c"] })))).toEqual(on({ kinds: ["c"] }));
    expect(save(load(on({ kinds: [] })))).toEqual(on({ kinds: [] }));
  });

  it("drop the stored one its parameter does not take, and keep one the source lacks", () => {
    expect(save(load(on({ few: 99, solo: false, retired: "x" })))).toEqual(
      on({ solo: false, retired: "x" }),
    );
  });

  it("are written for each source a shelf combines, in its own place", () => {
    const stored = union(on({ few: 3 }), tab, on({ few: 5 }, { limit: 4 }));
    expect(save(load(stored))).toEqual(union(on(), tab, on({ few: 5 }, { limit: 4 })));
  });

  it("stay as stored while the plugin is away or the source declares none", () => {
    const params = { few: 99, solo: true, retired: "x" };
    for (const source of [on(params), union(tab, on(params))])
      expect(save(load(source), false)).toEqual(source);
    const other = on(params, { sourceId: "acme.bare" });
    expect(save(load(other))).toEqual(other);
  });

  it("are the declared ones first when the shelf holds as many as it can", () => {
    const old = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(i), i]));
    const saved = save(load(on({ ...old, few: 5 }))) as { params: Doc };
    expect(Object.keys(saved.params)).toHaveLength(16);
    expect(saved.params).toMatchObject({ few: 5, "0": 0, "14": 14 });
  });
});

describe("another source", () => {
  it("starts from its defaults, and the same one keeps its values", () => {
    const draft = load(on({ few: 5 }));
    expect(save(withExternal(draft, "acme.picks"))).toEqual(on({ few: 5 }));
    expect(save(withExternal(draft, "acme.bare"))).toEqual(
      on(undefined, { sourceId: "acme.bare" }),
    );
  });

  it("starts from its defaults in a combined shelf, its sort kept", () => {
    const child = on({ few: 5 }, { sort: "recent", limit: 3 });
    expect(withChildValue(child, "external", "acme.picks")).toEqual(child);
    expect(withChildValue(child, "external", "acme.bare")).toEqual({
      type: "external",
      sourceId: "acme.bare",
      sort: "recent",
      limit: 3,
    });
  });

  it("takes no value along through a change of type and back", () => {
    const externals = [{ id: "acme.picks", title: "Picks" }];
    const choices = { collections: [], tabs: [], externals, recipes: [], newShelf: "New shelf" };
    const away = withSourceType(load(on({ few: 5 })), "tab", choices);
    expect(save(away)).toEqual(tab);
    expect(save(withSourceType(away, "external", choices))).toEqual(on());
  });
});

it("offers a plugin's source with what it declares, plain or context-aware", () => {
  const { choices } = registrations([
    { kind: "source", d: { id: "acme.picks", parameters: PARAMETERS } },
    { kind: "contextSource", d: { id: "acme.near", parameters: PARAMETERS } },
    { kind: "source", d: { id: "acme.bare" } },
  ]);
  expect(choices.sources().map((s) => [s.id, s.parameters])).toEqual([
    ["acme.picks", PARAMETERS],
    ["acme.bare", undefined],
    ["acme.near", PARAMETERS],
  ]);
});
