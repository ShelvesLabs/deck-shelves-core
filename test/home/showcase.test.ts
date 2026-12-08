import { describe, expect, it } from "vitest";
import { showcase, showcaseShelves } from "../../src/home/showcase";
import { manualEnvironment } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const on = (fields: Doc = {}): Doc => ({
  showcaseModeEnabled: true,
  showcaseStartAfterSeconds: 15,
  showcaseDwellSeconds: 3,
  shelves: [
    { id: "a", enabled: true },
    { id: "b", enabled: true },
  ],
  ...fields,
});

function rig(start: Doc, counts: Record<string, number> = { a: 3, b: 2 }) {
  const env = manualEnvironment(0);
  let doc = start;
  let away = false;
  const focused: string[] = [];
  const walk = showcase({
    document: () => doc,
    timers: env.timers,
    random: () => 0.99,
    shows: (shelf) => shelf.visibility !== "never",
    cards: (id) => counts[id] ?? 0,
    focus(id, index) {
      if (index >= (counts[id] ?? 0)) return false;
      focused.push(`${id}${index}`);
      return true;
    },
    away: () => away,
  });
  return {
    env,
    walk,
    focused,
    set(next: Doc) {
      doc = { ...doc, ...next };
      walk.changed();
    },
    setAway(next: boolean) {
      away = next;
    },
  };
}

describe("the showcase", () => {
  it("visits the shelves on, not hidden and shown, only the listed ones when it lists any", () => {
    const doc = on({
      shelves: [
        { id: "a", enabled: true },
        { id: "b", enabled: true, hidden: true },
        { id: "c", enabled: true, visibility: "never" },
        { id: "d" },
      ],
      smartShelvesEnabled: true,
      smartShelves: [{ id: "m" }, { id: "n", enabled: false }],
    });
    const shows = (s: Doc) => s.visibility !== "never";
    expect(showcaseShelves(doc, shows)).toEqual(["a", "m"]);
    expect(showcaseShelves({ ...doc, showcaseShelfIds: ["m"] }, shows)).toEqual(["m"]);
  });

  it("starts after the wait and moves one shelf at a time, each on its next card", async () => {
    const r = rig(on());
    await r.env.advance(14_999);
    expect(r.focused).toEqual([]);
    await r.env.advance(1);
    expect(r.focused).toEqual(["a0"]);
    await r.env.advance(3_000 * 4);
    expect(r.focused).toEqual(["a0", "b0", "a1", "b1", "a2"]);
  });

  it("picks at random with the option", async () => {
    const r = rig(on({ showcaseRandomize: true }));
    await r.env.advance(15_000 + 3_000);
    expect(r.focused).toEqual(["b0", "b1"]);
  });

  it("pans through up to the cards per visit, each with its own dwell", async () => {
    const r = rig(
      on({ showcasePanCards: true, showcaseCardsPerShelf: 2, showcaseCardDwellSeconds: 1 }),
      { a: 3, b: 1 },
    );
    await r.env.advance(15_000);
    expect(r.focused).toEqual(["a0"]);
    await r.env.advance(3_000);
    expect(r.focused).toEqual(["a0", "a1"]);
    await r.env.advance(1_000);
    expect(r.focused).toEqual(["a0", "a1", "b0"]);
    await r.env.advance(3_000);
    expect(r.focused).toEqual(["a0", "a1", "b0", "a2"]);
  });

  it("stops at input and waits again, or goes on with the option off", async () => {
    const r = rig(on());
    await r.env.advance(15_000);
    r.walk.activity();
    expect(r.walk.running()).toBe(false);
    await r.env.advance(14_000);
    expect(r.focused).toEqual(["a0"]);
    // It starts again from the first shelf, on that shelf's next card.
    await r.env.advance(1_000);
    expect(r.focused).toEqual(["a0", "a1"]);

    const kept = rig(on({ showcaseStopOnInteraction: false }));
    await kept.env.advance(15_000);
    kept.walk.activity();
    await kept.env.advance(3_000);
    expect(kept.focused).toEqual(["a0", "b0"]);
  });

  it("stops while the client's own screensaver shows or the page has no focus", async () => {
    const r = rig(on());
    await r.env.advance(15_000);
    r.setAway(true);
    await r.env.advance(3_000);
    expect(r.walk.running()).toBe(false);
    await r.env.advance(15_000);
    expect(r.focused).toEqual(["a0"]);
    r.setAway(false);
    await r.env.advance(15_000);
    expect(r.walk.running()).toBe(true);
  });

  it("stops when turned off and keeps the start between 15 and 600 s", async () => {
    const r = rig(on({ showcaseStartAfterSeconds: 1 }));
    await r.env.advance(14_000);
    expect(r.focused).toEqual([]);
    await r.env.advance(1_000);
    expect(r.walk.running()).toBe(true);
    r.set({ showcaseModeEnabled: false });
    expect(r.walk.running()).toBe(false);
    await r.env.advance(60_000);
    expect(r.focused).toEqual(["a0"]);
  });
});
