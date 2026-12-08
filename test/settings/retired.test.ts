import { describe, expect, it } from "vitest";
import { migrate as migrateDoc } from "../../src/settings/model";
import { fixture } from "../support/reference";
import type { Doc, Stored } from "../../src/settings/values";

const migrate = (doc: Doc): Doc => migrateDoc(doc) as Doc;
type Case = { id: string; read?: Doc; unavailable?: string };

const earlier = (shelves: Doc[], extra: Doc = {}): Doc => ({ schemaVersion: 2, shelves, ...extra });
const shelf = (fields: Doc): Doc => ({
  id: "s",
  title: "S",
  enabled: true,
  updatedAt: 5,
  ...fields,
});
const filterShelf = (filterGroup: unknown) =>
  shelf({ source: { type: "filter", filter: { filterGroup } } });
const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((c) => [c.id, c]));

describe("retired ids of the earlier line", () => {
  it("read each reference group as the group the reference rewrote it to", () => {
    const inputs = byId(
      fixture<{ cases: { id: string; group: Doc }[] }>("inputs/filters.json").cases,
    );
    const rewritten = fixture<Case[]>("results/filters.json").filter((c) => c.read);
    expect(rewritten.length).toBeGreaterThan(4);
    for (const { id, read } of rewritten) {
      const ours = migrate(earlier([filterShelf(inputs.get(id)?.group)]));
      expect(ours, id).toEqual(migrate(earlier([filterShelf(read)])));
    }
  });

  it("read each reference sort as the key the reference rewrote it to", () => {
    const inputs = byId(fixture<{ cases: Doc[] }>("inputs/sorts.json").cases as { id: string }[]);
    const results = fixture<{ sorts: (Case & { read?: { sort: unknown; reverse: unknown } })[] }>(
      "results/sorts.json",
    ).sorts;
    for (const { id, read } of results.filter((c) => c.read)) {
      const input = inputs.get(id) as Doc;
      const ours = migrate(earlier([shelf({ sort: input.sort, sortReverse: input.reverse })]));
      expect([(ours.shelves as Doc[])[0].sort, (ours.shelves as Doc[])[0].sortReverse], id).toEqual(
        [read?.sort, read?.reverse],
      );
    }
  });

  it("read each reference source as the source the reference rewrote it to", () => {
    const inputs = byId(fixture<{ cases: Doc[] }>("inputs/sources.json").cases as { id: string }[]);
    const results = fixture<(Case & { read?: Doc })[]>("results/sources.json");
    for (const { id, read } of results.filter((c) => c.read)) {
      const input = inputs.get(id) as Doc;
      const ours = migrate(earlier([shelf({ source: input.source, sort: input.sort })]));
      const theirs = migrate(earlier([shelf({ source: read?.source, sort: read?.sort })]));
      expect((ours.shelves as Doc[])[0].source, id).toEqual((theirs.shelves as Doc[])[0].source);
    }
  });

  it("keep a retired id without a replacement as stored, so it never runs again", () => {
    const group = { mode: "and", items: [{ type: "launchCount", params: { min: 3 } }] };
    const doc = migrate(
      earlier([
        filterShelf(group),
        shelf({
          id: "t",
          sort: "most_launched",
          source: { type: "builtin", sourceId: "recently_updated" },
        }),
      ]),
    );
    expect((((doc.shelves as Stored[])[0].source as Stored).filter as Stored).condition).toEqual({
      match: "all",
      conditions: [{ filter: "launchCount", options: { min: 3 } }],
    });
    expect((doc.shelves as Doc[])[1].sort).toBe("most_launched");
    expect((doc.shelves as Doc[])[1].source).toEqual({
      type: "builtin",
      sourceId: "recently_updated",
    });
  });

  it("rewrite the smart modes that duplicated another, carrying the rotation", () => {
    const doc = migrate({
      schemaVersion: 2,
      smartShelves: [
        { id: "a", title: "A", mode: "seasonal_rotation", smartParams: { minDeckLevel: 2 } },
        { id: "b", title: "B", mode: "monthly_spotlight", smartParams: { rotateEveryDays: 45 } },
        { id: "c", title: "C", mode: "quick_play", compositeModes: ["long_session_night"] },
      ],
    });
    expect(
      (doc.smartShelves as Doc[]).map((m: Doc) => [m.mode, m.smartParams, m.compositeModes]),
    ).toEqual([
      ["weekly_rotation", { rotateEveryDays: 90, minDeckLevel: 2 }, undefined],
      ["weekly_rotation", { rotateEveryDays: 45 }, undefined],
      ["quick_play", undefined, ["long_session"]],
    ]);
  });

  it("move a built-in list named as external one tick ahead, also inside a profile", () => {
    const external = shelf({ source: { type: "external", sourceId: "pinned_games" } });
    const doc = migrate(
      earlier([external], {
        profiles: [{ id: "p", name: "P", snapshot: { shelves: [external] } }],
      }),
    );
    expect([(doc.shelves as Doc[])[0].source, (doc.shelves as Doc[])[0].updatedAt]).toEqual([
      { type: "builtin", sourceId: "pinned_games" },
      6,
    ]);
    expect(
      ((((doc.profiles as Doc[])[0].snapshot as Doc).shelves as Doc[])[0].source as Doc).type,
    ).toBe("builtin");
  });

  it("leave a version 3 document alone", () => {
    const doc = {
      schemaVersion: 3,
      shelves: [shelf({ sort: "most_ignored", source: { type: "tab", tab: "all" } })],
    };
    expect((migrate(doc).shelves as Doc[])[0].sort).toBe("most_ignored");
  });
});
