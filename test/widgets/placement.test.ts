import type { WidgetProviderDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import {
  type WidgetPlacement,
  widgetCollapsed,
  widgetContext,
  widgetOrder,
  widgetPinned,
  widgetState,
} from "../../src/widgets/placement";
import { liveRules } from "../support/rules";

const list = (kind: string, extra: Record<string, unknown> = {}) => ({
  mode: "any",
  rules: [{ kind, ...extra }],
});
const SHELF = { id: "s1", title: "Short games", appids: [10, 20] };
const placed = (extra: Partial<WidgetPlacement> = {}): WidgetPlacement => ({
  provider: "played",
  place: "shelf",
  size: "1x1",
  ...extra,
});
const provider = (isEmpty?: (data: unknown) => boolean): WidgetProviderDescriptor => ({
  id: "played",
  displayName: "Played",
  render: () => null,
  ...(isEmpty ? { isEmpty } : {}),
});
const spot = {
  focusedAppid: 10,
  shelfId: "s1",
  shelf: SHELF,
  signal: new AbortController().signal,
};

describe("a widget's context", () => {
  it("carries the shelf it sits inside and its rule lists", () => {
    const context = widgetContext(
      placed({ visibility: list("docked"), autoPin: list("charging") }),
      spot,
    );
    expect(context.shelf).toEqual(SHELF);
    expect(context.shelfId).toBe("s1");
    expect(context.rules).toEqual({
      visibility: { mode: "any", rules: [{ kind: "docked" }] },
      pin: { mode: "any", rules: [{ kind: "charging" }] },
    });
  });

  it("gives no shelf outside the shelf place, and no list a placement leaves empty", () => {
    const context = widgetContext(
      placed({ place: "chip", visibility: { mode: "all", rules: [] }, autoCollapse: "x" }),
      spot,
    );
    expect(context.shelf).toBeNull();
    expect(context.shelfId).toBe("s1");
    expect(context.rules).toEqual({});
  });
});

describe("whether a widget is drawn", () => {
  it("leaves while its visibility does not hold, and shows when it does", async () => {
    const live = await liveRules({ externalDisplay: true, charging: true });
    const docked = placed({ visibility: list("docked") });
    expect(widgetState(docked, live.rules, provider(), 1)).toBe("shown");
    await live.set({ externalDisplay: false, charging: true });
    expect(widgetState(docked, live.rules, provider(), 1)).toBe("gone");
    await live.core.teardown();
  });

  it("with nothing to show, leaves, or keeps its place when the user asked", async () => {
    const live = await liveRules({});
    const empty = provider((data) => data === 0);
    expect(widgetState(placed(), live.rules, empty, 0)).toBe("gone");
    expect(widgetState(placed({ whenEmpty: "reserve" }), live.rules, empty, 0)).toBe("reserved");
    expect(widgetState(placed({ whenEmpty: "reserve" }), live.rules, empty, 3)).toBe("shown");
    await live.core.teardown();
  });

  it("shows when the provider's empty answer throws", async () => {
    const live = await liveRules({});
    const broken = provider(() => {
      throw new Error("no answer");
    });
    expect(widgetState(placed(), live.rules, broken, 0)).toBe("shown");
    await live.core.teardown();
  });
});

describe("a widget's pin and collapse", () => {
  it("puts the widgets whose pin holds first, never without a pin", async () => {
    const live = await liveRules({ charging: true });
    const first = placed({ provider: "a" });
    const second = placed({ provider: "b", autoPin: list("charging") });
    const third = placed({ provider: "c", autoPin: list("offline") });
    expect(widgetOrder([first, second, third], live.rules).map((p) => p.provider)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(widgetPinned(first, live.rules)).toBe(false);
    await live.core.teardown();
  });

  it("collapses only on a collapse rule that holds", async () => {
    const live = await liveRules({ storageFreePercent: 5 });
    expect(widgetCollapsed(placed({ autoCollapse: list("lowStorage") }), live.rules)).toBe(true);
    expect(widgetCollapsed(placed({ autoCollapse: list("docked") }), live.rules)).toBe(false);
    expect(widgetCollapsed(placed(), live.rules)).toBe(false);
    await live.core.teardown();
  });
});
