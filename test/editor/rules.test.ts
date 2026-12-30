// The rule lists' kinds and edits, and the decoration cards' modes and first card, against the
// 3.4.2 editors.
import { describe, expect, it } from "vitest";
import { withMode, withLinkUrl, withNewCard } from "../../src/editor/decorations";
import {
  addRule,
  monthDay,
  PRESETS,
  partOf,
  pickPolarity,
  RULE_CATEGORIES,
  ruleList,
  withRules,
} from "../../src/editor/rules";
import { OFFICIAL_RULE_KINDS } from "../../src/providers/rules";
import { draftOf } from "./support";

const kind = (name: string) =>
  RULE_CATEGORIES.flatMap((c) => c.kinds).find(
    (k) => k.kind === name,
  ) as (typeof RULE_CATEGORIES)[number]["kinds"][number];

describe("the rule kinds", () => {
  it("are the core's 23 in eight categories", () => {
    expect(RULE_CATEGORIES.map((c) => c.id)).toEqual([
      "time",
      "session",
      "power",
      "connectivity",
      "display",
      "perf",
      "peripherals",
      "device",
    ]);
    const kinds = RULE_CATEGORIES.flatMap((c) => c.kinds.map((k) => k.kind));
    expect([...kinds].sort()).toEqual([...OFFICIAL_RULE_KINDS].sort());
  });

  it("start with the reference's defaults", () => {
    const defaults = Object.fromEntries(
      RULE_CATEGORIES.flatMap((c) => c.kinds).map((k) => [k.kind, k.defaults ?? {}]),
    );
    expect(defaults).toMatchObject({
      timeWindow: { start: 9, end: 17 },
      timeOfDayPeriod: { period: "evening" },
      dayOfWeek: { days: [] },
      weekend: { value: "weekend" },
      season: { season: "summer" },
      holiday: { ranges: [{ start: "12-20", end: "12-31" }] },
      battery: { below: 20 },
      libraryAvailable: { category: "external" },
      resolution: { minWidth: 1920 },
      highCpu: { above: 80 },
      lowMemory: { below: 15 },
      lowFrameBudget: { belowFps: 45 },
      lowStorage: { below: 10 },
      device: { value: "deck" },
      inputMode: { value: "pointer" },
      charging: {},
    });
    const inverses = RULE_CATEGORIES.flatMap((c) => c.kinds)
      .filter((k) => k.inverse)
      .map((k) => k.kind);
    expect(inverses).toEqual([
      "lastGameSource",
      "gameRunning",
      "charging",
      "offline",
      "libraryAvailable",
      "externalDisplay",
      "docked",
      "ultrawide",
      "highCpu",
      "lowMemory",
      "lowFrameBudget",
      "lowStorage",
      "controllerConnected",
      "headphonesConnected",
      "bluetoothConnected",
    ]);
  });
});

describe("a rule list's edits", () => {
  it("adds a kind once with its defaults, and stores no list without rules", () => {
    const one = addRule(ruleList(undefined), kind("battery"));
    expect(one).toEqual({ mode: "any", rules: [{ kind: "battery", below: 20 }] });
    expect(addRule(ruleList(one), kind("battery"))).toEqual(one);
    expect(withRules(ruleList(one), [])).toBeUndefined();
  });

  it("adds a kind or its inverse, and flips the one in the list in place", () => {
    const list = ruleList({ mode: "all", rules: [{ kind: "battery", below: 20 }] });
    const inverse = pickPolarity(list, kind("highCpu"), true);
    expect(inverse).toEqual({
      mode: "all",
      rules: [
        { kind: "battery", below: 20 },
        { kind: "highCpu", above: 80, not: true },
      ],
    });
    expect(pickPolarity(ruleList(inverse), kind("highCpu"), false)?.rules[1]).toEqual({
      kind: "highCpu",
      above: 80,
    });
  });

  it("reads none and a malformed value as an empty list joined by any", () => {
    expect(ruleList({ mode: "all" })).toEqual({ mode: "any", rules: [] });
    expect(ruleList({ mode: "odd", rules: [] }).mode).toBe("any");
  });

  it("has the two presets of the time category", () => {
    expect(PRESETS.evenings).toEqual({
      mode: "any",
      rules: [{ kind: "timeWindow", start: 18, end: 23 }],
    });
    expect(PRESETS.weekends).toEqual({ mode: "any", rules: [{ kind: "dayOfWeek", days: [0, 6] }] });
  });

  it("writes holiday days as MM-DD and reads them back", () => {
    expect(monthDay(3, 7)).toBe("03-07");
    expect([partOf("12-20", 0), partOf("12-20", 1), partOf(undefined, 0)]).toEqual([12, 20, 1]);
  });
});

describe("the decoration cards", () => {
  const card = { position: 0, size: "normal" as const };

  it("keep the other mode's value out, and none clears the text, the image and the link", () => {
    const text = withMode({ ...card, image: "/a.png" }, "text");
    expect(text).toMatchObject({ image: undefined, text: "" });
    const linked = withLinkUrl({ ...text, text: "Hi" }, "x".repeat(600));
    expect(linked.link).toEqual({ type: "url", value: "x".repeat(512) });
    expect(withMode(linked, "none")).toMatchObject({
      text: undefined,
      image: undefined,
      link: undefined,
    });
    expect(withLinkUrl(linked, "").link).toBeUndefined();
  });

  it("sort a shelf by hand on its first card, the earlier key as the base order", () => {
    const draft = draftOf({ sourceType: "tab", sort: "playtime", syntheticCards: [] });
    const next = withNewCard(draft, 2, [11, 12, 13]);
    expect(next).toMatchObject({
      sort: "manual",
      sortReverse: false,
      manualBaseSort: "playtime",
      manualOrder: [11, 12, 13],
      syntheticCards: [{ position: 2, size: "normal" }],
    });
    const again = withNewCard(next, 0, [99]);
    expect(again.manualOrder).toEqual([11, 12, 13]);
    expect(again.syntheticCards).toHaveLength(2);
    const manual = withNewCard(draftOf({ sort: "manual", manualOrder: [5] }), 0, [1]);
    expect(manual.manualOrder).toEqual([5]);
  });

  it("sort a lone filter source by hand on its first card, its own sort as the base order", () => {
    const draft = draftOf({ syntheticCards: [] });
    const next = withNewCard({ ...draft, filter: { ...draft.filter, sort: "playtime" } }, 0, [7]);
    expect(next.filter.sort).toBe("manual");
    expect(next).toMatchObject({ manualBaseSort: "playtime", manualOrder: [7] });
    expect(next.sort).toBe(draft.sort);
  });
});
