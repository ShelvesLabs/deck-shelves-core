import { describe, expect, it } from "vitest";
import type { SettingsDocument } from "../../src/settings/model";
import { canonicalShelf } from "../../src/shelves/canonical";
import { homeVisibility } from "../../src/visibility/home";
import { judgedEntry } from "../../src/visibility/visibility";
import { liveRules } from "../support/rules";
import type { Doc } from "../../src/settings/values";

const THURSDAY_3PM = Date.parse("2026-10-15T15:00:00Z");
const docked = { mode: "any", rules: [{ kind: "externalDisplay" }] };

async function home(doc: Doc, readings = {}) {
  let shown = doc as SettingsDocument;
  const heard = new Set<() => void>();
  const document = {
    current: () => shown,
    subscribe(listener: () => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
  const live = await liveRules(readings, { now: THURSDAY_3PM });
  // A loaded library with no app reads as empty 10 s on, and keeps no timer after.
  await live.env.advance(10_000);
  const turned: string[][] = [];
  const view = homeVisibility({
    document,
    rules: live.rules,
    environment: live.env,
    onBoundary: (ids) => turned.push([...ids]),
  });
  let told = 0;
  view.subscribe(() => told++);
  return {
    ...live,
    view,
    turned,
    told: () => told,
    save(next: Doc) {
      shown = next as SettingsDocument;
      for (const listener of [...heard]) listener();
    },
  };
}

describe("the Home's rules", () => {
  it("judges a smart shelf's visibility, the pins and the collapses again when a reading changes", async () => {
    const shelf = { id: "couch", enabled: true, autoPin: docked, autoCollapse: docked };
    const doc = {
      smartShelvesEnabled: true,
      autoCollapseEnabled: true,
      smartShelves: [{ id: "couch", enabled: true, visibility: docked }],
    };
    const h = await home(doc, { externalDisplay: false });
    expect([...h.view.smartShown()]).toEqual([]);
    await h.set({ externalDisplay: true });
    expect(h.told()).toBeGreaterThan(0);
    expect(h.view.pinned(shelf)).toBe(true);
    expect(h.view.collapsed(shelf)).toBe(true);
    expect([...h.view.smartShown()]).toEqual(["couch"]);
    h.save({ ...doc, autoCollapseEnabled: false });
    expect(h.view.collapsed(shelf)).toBe(false);
    expect(h.view.pinned({ id: "plain" } as Doc)).toBe(false);
  });

  it.each([{ lightModeEnabled: true }, {}, { advancedModeEnabled: true }])(
    "judges a smart shelf's rules the same at every interface level: %o",
    async (level) => {
      const smartShelves = [
        { id: "couch", enabled: true, visibility: docked },
        { id: "always", enabled: true },
      ];
      const doc = { smartShelvesEnabled: true, smartShelves, ...level };
      const h = await home(doc, { externalDisplay: false });
      expect([...h.view.smartShown()]).toEqual(["always"]);
      await h.set({ externalDisplay: true });
      expect([...h.view.smartShown()]).toEqual(["couch", "always"]);
    },
  );

  it("turns at the next hour a smart shelf can change, with one timer, telling which shelves read the clock", async () => {
    const doc = {
      smartShelvesEnabled: true,
      smartShelves: [
        { id: "office", enabled: true, visibleHours: [{ start: 9, end: 17 }] },
        { id: "evening", enabled: false, visibleHours: [{ start: 18, end: 23 }] },
        { id: "always", enabled: true },
      ],
    };
    const h = await home(doc);
    expect([...h.view.smartShown()]).toEqual(["office", "always"]);
    expect(h.env.pending).toBe(1);
    await h.env.advance(2 * 3_600_000);
    expect(h.turned).toEqual([["office", "evening"]]);
    expect([...h.view.smartShown()]).toEqual(["always"]);
    expect(h.env.pending).toBe(1);
  });

  it("shows a recipe's own hours on the Home when the shelf sets none", async () => {
    const h = await home({
      smartShelvesEnabled: true,
      smartShelves: [
        { id: "spare", enabled: true, mode: "spare_time" },
        {
          id: "spare-own",
          enabled: true,
          mode: "spare_time",
          visibleHours: [{ start: 14, end: 16 }],
        },
      ],
    });
    expect([...h.view.smartShown()]).toEqual(["spare-own"]);
    expect(h.rules.shows({ mode: "spare_time" }, false)).toBe(true);
  });

  it("keeps no timer while smart shelves are off, and none after the teardown", async () => {
    const h = await home({
      smartShelvesEnabled: false,
      smartShelves: [{ id: "office", enabled: true, visibleHours: [{ start: 9, end: 17 }] }],
    });
    expect(h.env.pending).toBe(0);
    h.save({
      smartShelvesEnabled: true,
      smartShelves: [{ id: "o", enabled: true, visibleHours: [{ start: 9, end: 17 }] }],
    });
    expect(h.env.pending).toBe(1);
    h.view.teardown();
    expect(h.env.pending).toBe(0);
  });
});

describe("the Home's order", () => {
  const shelves = [
    { id: "a", enabled: true },
    { id: "b", enabled: true, autoPin: { rules: [{ kind: "dayOfWeek", days: [4] }] } },
    { id: "off", enabled: false },
    { id: "gone", enabled: true, hidden: true },
  ];
  const smartShelves = [
    { id: "s1", enabled: true },
    { id: "s2", enabled: true, visibleHours: [{ start: 0, end: 1 }] },
  ];
  const ids = async (doc: Doc) => (await home(doc)).view.order().map((r) => r.id);

  it("puts the smart group first unless it goes to the bottom or the recents are hidden, the pinned first", async () => {
    const doc = { shelves, smartShelves, smartShelvesEnabled: true };
    expect(await ids(doc)).toEqual(["b", "s1", "a"]);
    expect(await ids({ ...doc, smartShelvesAtBottom: true })).toEqual(["b", "a", "s1"]);
    expect(await ids({ ...doc, hideRecents: true })).toEqual(["b", "a", "s1"]);
    expect(await ids({ ...doc, smartShelvesEnabled: false })).toEqual(["b", "a"]);
  });

  it("shows a plain shelf only while its visibility tree holds, and turns at its next hour", async () => {
    const sunday = { mode: "any", rules: [{ kind: "dayOfWeek", days: [0] }] };
    const evening = { mode: "any", rules: [{ kind: "timeWindow", start: 16, end: 23 }] };
    const h = await home({
      shelves: [
        { id: "c", enabled: true, visibility: sunday },
        { id: "d", enabled: true, visibility: evening },
        { id: "e", enabled: true },
      ],
    });
    expect(h.view.order().map((r) => r.id)).toEqual(["e"]);
    expect(h.env.pending).toBe(1);
    await h.env.advance(3_600_000);
    expect(h.view.order().map((r) => r.id)).toEqual(["d", "e"]);
    expect(h.told()).toBeGreaterThan(0);
  });

  it("judges a plain shelf by the hours and days its own entry holds", async () => {
    const evening = { id: "evening", enabled: true, visibleHours: [{ start: 16, end: 23 }] };
    const h = await home({
      shelves: [
        evening,
        { id: "sunday", enabled: true, visibleDaysOfWeek: [0] },
        { id: "always", enabled: true, refreshIntervalMinutes: 5 },
      ],
    });
    expect(h.view.order().map((r) => r.id)).toEqual(["always"]);
    await h.env.advance(3_600_000);
    expect(h.view.order().map((r) => r.id)).toEqual(["evening", "always"]);
    h.save({ shelves: [{ ...evening, visibleHours: [{ start: 20, end: 23 }] }] });
    expect(h.view.order()).toEqual([]);
  });

  it("follows the unified order, skipping what it names and does not show, then the rest", async () => {
    const doc = {
      shelves,
      smartShelves,
      smartShelvesEnabled: true,
      unifiedListEnabled: true,
      allShelvesOrder: ["s1", "nothing", "s2", "a"],
    };
    expect(await ids(doc)).toEqual(["b", "s1", "a"]);
  });

  it("draws Surprise Me's recipes for the day, the same all day", async () => {
    const doc = { shelves: [], smartShelves, smartShelvesEnabled: true, smartSurpriseMe: true };
    const h = await home({ ...doc, smartSurpriseMeCount: 3 });
    const rows = h.view.order();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.id === `surprise_${r.mode}` && r.smart)).toBe(true);
    await h.env.advance(3 * 3_600_000);
    h.save({ ...doc, smartSurpriseMeCount: 3 });
    expect(h.view.order()).toEqual(rows);
    const turns = (await home(doc)).view.order().length;
    expect([2, 3, 4]).toContain(turns);
  });
});

describe("what the rules judge of a shelf", () => {
  const office = [{ start: 9, end: 17 }];

  it("is a smart shelf's tree, hours and days, with its recipe", () => {
    const smart = { id: "m", mode: "quick_play", visibility: docked, visibleHours: office };
    expect(judgedEntry(canonicalShelf({ ...smart, visibleDaysOfWeek: [1] }, "smart"))).toEqual({
      visibility: docked,
      visibleHours: office,
      visibleDaysOfWeek: [1],
      mode: "quick_play",
    });
  });

  it("is a stored shelf's tree, with the hours and days of its own entry and no recipe", () => {
    const source = { type: "smart", mode: "quick_play" };
    const shelf = canonicalShelf({ id: "s", source, visibleHours: office }, "shelf");
    expect(judgedEntry(shelf)).toEqual({ visibleHours: office });
  });
});
