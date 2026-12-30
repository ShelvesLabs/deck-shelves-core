// The docked and low storage rules, for shelves, widgets and profile triggers alike.
import { describe, expect, it } from "vitest";
import { RULE_CATEGORIES } from "../../src/editor/rules";
import { liveRules } from "../support/rules";

const tree = (rule: Record<string, unknown>) => ({ mode: "any", rules: [rule] });
const DOCK = { externalDisplay: true, charging: true };

describe("the docked rule", () => {
  it("holds with a screen and power from the dock, and not on either alone", async () => {
    const live = await liveRules(DOCK);
    expect(live.rules.holds(tree({ kind: "docked" }))).toBe(true);
    expect(live.rules.holds(tree({ kind: "docked", not: true }))).toBe(false);
    await live.set({ externalDisplay: true, charging: false });
    expect(live.rules.holds(tree({ kind: "docked" }))).toBe(false);
    await live.set({ externalDisplay: false, charging: true });
    expect(live.rules.holds(tree({ kind: "docked" }))).toBe(false);
    await live.core.teardown();
  });

  it("shows Not docked before the display is read, without counting it as a trigger", async () => {
    const live = await liveRules({ charging: true });
    const notDocked = tree({ kind: "docked", not: true });
    expect(live.rules.holds(notDocked)).toBe(true);
    expect(live.rules.triggers(notDocked)).toBe(false);
    await live.set({ externalDisplay: false, charging: true });
    expect(live.rules.triggers(notDocked)).toBe(true);
    await live.core.teardown();
  });

  it("counts as a trigger only once the display is read", async () => {
    const live = await liveRules({ charging: true });
    expect(live.rules.triggers(tree({ kind: "docked" }))).toBe(false);
    await live.set(DOCK);
    expect(live.rules.triggers(tree({ kind: "docked" }))).toBe(true);
    await live.core.teardown();
  });
});

describe("the low storage rule", () => {
  it("holds at or below the free share asked, ten percent by default", async () => {
    const live = await liveRules({ storageFreePercent: 8 });
    expect(live.rules.holds(tree({ kind: "lowStorage" }))).toBe(true);
    expect(live.rules.holds(tree({ kind: "lowStorage", below: 5 }))).toBe(false);
    expect(live.rules.holds(tree({ kind: "lowStorage", not: true }))).toBe(false);
    await live.set({ storageFreePercent: 40 });
    expect(live.rules.holds(tree({ kind: "lowStorage" }))).toBe(false);
    expect(live.rules.holds(tree({ kind: "lowStorage", below: 50 }))).toBe(true);
    await live.core.teardown();
  });

  it("never holds nor triggers before the place reads the free space", async () => {
    const live = await liveRules({});
    expect(live.rules.holds(tree({ kind: "lowStorage" }))).toBe(false);
    expect(live.rules.triggers(tree({ kind: "lowStorage" }))).toBe(false);
    await live.core.teardown();
  });

  it("shows Enough storage before the free space is read, without counting it as a trigger", async () => {
    const live = await liveRules({});
    const enough = tree({ kind: "lowStorage", not: true });
    expect(live.rules.holds(enough)).toBe(true);
    expect(live.rules.triggers(enough)).toBe(false);
    await live.set({ storageFreePercent: 60 });
    expect(live.rules.holds(enough)).toBe(true);
    expect(live.rules.triggers(enough)).toBe(true);
    await live.core.teardown();
  });
});

describe("the rule lists' new kinds", () => {
  it("offers docked among the display rules and low storage among performance", () => {
    const kinds = (id: string) =>
      RULE_CATEGORIES.find((c) => c.id === id)?.kinds.map((k) => k.kind);
    expect(kinds("display")).toContain("docked");
    expect(kinds("perf")).toContain("lowStorage");
  });

  it("lists them in the trigger catalog", async () => {
    const live = await liveRules({});
    const catalog = live.core.runtime.global.api.listTriggerCatalog();
    expect(catalog.find((k) => k.kind === "docked")?.category).toBe("display");
    expect(catalog.find((k) => k.kind === "lowStorage")?.defaults).toEqual({ below: 10 });
    await live.core.teardown();
  });
});
