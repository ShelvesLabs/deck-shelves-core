import { describe, expect, it } from "vitest";
import { SLIDE, slideAt } from "../../src/shelves/slide";

describe("a row's slide", () => {
  it("goes from one place to the other, slow at both ends", () => {
    const at = [0, 0.1, 0.5, 0.9, 1].map((part) => slideAt(100, 200, part * SLIDE.moveMs));
    expect(at[0]).toBe(100);
    expect(at[1]).toBeLessThan(105);
    expect(at[2]).toBeCloseTo(150);
    expect(at[3]).toBeGreaterThan(195);
    expect(at[4]).toBe(200);
  });

  it("stays at its ends before and after its time", () => {
    expect(slideAt(200, 100, -5)).toBe(200);
    expect(slideAt(200, 100, SLIDE.landMs)).toBe(100);
  });

  it("is over before the focus lands", () => {
    expect(SLIDE.moveMs).toBeLessThan(SLIDE.landMs);
  });
});
