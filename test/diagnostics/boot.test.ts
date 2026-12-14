// The start block of the Diagnostics' copied text.
import { describe, expect, it } from "vitest";
import { bootLines } from "../../src/diagnostics/boot";
import { measures } from "../../src/diagnostics/measures";

const LABELS = {
  title: "Boot",
  origin: "Origin",
  phases: "Phases",
  firstDraw: "Supervisor",
  seeded: "Seeded cache",
};

describe("the start block", () => {
  it("says how the start came, its parts, the Home's first draw and the kept answers", () => {
    let now = 1_000;
    const m = measures(() => now);
    m.started(120);
    now = 1_900;
    m.mounted(400, 30, 3);
    now = 5_000;
    m.mounted(50, 30, 3);
    expect(
      bootLines(m.snapshot(), { newSession: true, safeMode: false, keptChars: 3_000 }, LABELS),
    ).toEqual([
      "Boot:",
      "  Origin: cold",
      "  Phases: critical 120ms · mount +500ms/400ms",
      "  Supervisor: ok",
      "  Seeded cache: ~3 KB",
    ]);
  });

  it("is pending until the Home draws, stays off in Safe Mode and dashes what it does not know", () => {
    const m = measures(() => 0).snapshot();
    const lines = (newSession: boolean | undefined, safeMode: boolean) =>
      bootLines(m, { newSession, safeMode, keptChars: 12 }, LABELS);
    expect(lines(false, false)).toEqual([
      "Boot:",
      "  Origin: warm",
      "  Phases: critical — · mount —",
      "  Supervisor: pending",
      "  Seeded cache: 12 B",
    ]);
    expect(lines(undefined, true).slice(1, 4)).toEqual([
      "  Origin: —",
      "  Phases: critical — · mount —",
      "  Supervisor: off: Safe Mode",
    ]);
  });
});
