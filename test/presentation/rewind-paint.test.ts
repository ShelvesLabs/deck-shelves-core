import { describe, expect, it } from "vitest";
import { paintPicture } from "../../src/presentation/rewind/paint";
import type { Op, PicturePlan } from "../../src/presentation/rewind/picture";

type Call = [string, ...unknown[]];

// A canvas that records what is drawn on it, and answers every other call with itself.
function recorder() {
  const calls: Call[] = [];
  const context: unknown = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          calls.push([name, ...args]);
          return context;
        },
      set: () => true,
    },
  );
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  return { calls, canvas };
}

const cover = (extra: Partial<Extract<Op, { kind: "art" }>>): Op => ({
  kind: "art",
  x: 100,
  y: 50,
  w: 40,
  h: 60,
  title: "A",
  look: "tall",
  ...extra,
});

const drawn = (op: Op) => {
  const { calls, canvas } = recorder();
  const plan: PicturePlan = { width: 400, height: 300, ops: [op] };
  paintPicture(canvas, plan);
  return calls.map((call) => call[0]);
};

describe("the picture's covers", () => {
  it("are clipped to their radius before they are drawn", () => {
    const { calls, canvas } = recorder();
    paintPicture(canvas, { width: 400, height: 300, ops: [cover({ radius: 5 })] });
    const names = calls.map((call) => call[0]);
    expect(calls.find((c) => c[0] === "roundRect")?.slice(1)).toEqual([
      100,
      50,
      40,
      60,
      [5, 5, 5, 5],
    ]);
    expect(names.indexOf("clip")).toBeLessThan(names.lastIndexOf("fillRect"));
  });

  it("stay square without a radius", () => {
    expect(drawn(cover({}))).not.toContain("clip");
  });

  it("take the radius at the top corners only on a shelf", () => {
    const { calls, canvas } = recorder();
    paintPicture(canvas, { width: 400, height: 300, ops: [cover({ radius: 5, topOnly: true })] });
    const shape = calls.find((c) => c[0] === "roundRect");
    expect(shape?.slice(1)).toEqual([100, 50, 40, 60, [5, 5, 0, 0]]);
  });

  it("turn about their pivot, undone for the next place", () => {
    const { calls, canvas } = recorder();
    const turn = { angle: -0.07, x: 120, y: 80 };
    paintPicture(canvas, { width: 400, height: 300, ops: [cover({ turn })] });
    const names = calls.map((c) => c[0]);
    const at = names.indexOf("rotate");
    expect(calls[at]).toEqual(["rotate", -0.07]);
    expect(calls[at - 1]).toEqual(["translate", 120, 80]);
    expect(calls[at + 1]).toEqual(["translate", -120, -80]);
    expect(names.lastIndexOf("restore")).toBeGreaterThan(at);
  });
});
