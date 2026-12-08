// The other copies' lines of the diagnostics: the edition and version, the earlier line, the state.
import { describe, expect, it } from "vitest";
import { copyLines } from "../../src/diagnostics/copies";

describe("the other copies' lines", () => {
  it("say each copy's edition, version and state, and nothing for a copy alone", () => {
    expect(copyLines([])).toEqual([]);
    expect(
      copyLines([
        { edition: "hub", version: "3.5.0", acts: false, state: "releasing" },
        { edition: "hub", version: "3.5.1", acts: false, reason: "teardown-pending" },
        { edition: "hub", version: "3.5.2", acts: false, reason: "teardown-unconfirmed" },
        { edition: "hub", version: "", acts: false },
      ]),
    ).toEqual([
      "Other copy: hub 3.5.0, releasing",
      "Other copy: hub 3.5.1, standing by (waiting for another copy's teardown)",
      "Other copy: hub 3.5.2, standing by (another copy's teardown unconfirmed)",
      "Other copy: hub, standing by",
    ]);
  });

  it("name a copy of the earlier line without an edition by its version, or by its line", () => {
    expect(
      copyLines([
        { edition: "", version: "3.4.2", acts: true, line: "earlier", state: "active" },
        { edition: "", version: "", acts: true, line: "earlier", state: "active" },
        { edition: "", version: "0.1.0", acts: true },
      ]),
    ).toEqual([
      "Other copy: 3.4.2, earlier line, acts",
      "Other copy: earlier line, acts",
      "Other copy: unnamed edition 0.1.0, acts",
    ]);
  });
});
