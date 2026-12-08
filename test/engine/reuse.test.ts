// The same case through the core and through a consumer that knows nothing of it: a plain Node
// script that only imports the package and reads the case as JSON.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { resolve } from "@santojon/resolver";
import { migrate } from "../../src/settings/model";
import { NAME_SORT } from "../../src/providers/definitions";
import { OFFICIAL, REFERENCE_CLOCK, referenceSnapshot } from "../support/snapshot";
import { engineRequest } from "../support/sources";
import type { Doc } from "../../src/settings/values";

const CONSUMER = `
import { resolve } from "@santojon/resolver";
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { request, snapshot } = JSON.parse(input);
const cells = new Map(snapshot.cells.map(([field, rows]) => [field, new Map(rows)]));
const result = resolve(request, { ...snapshot, cells });
process.stdout.write(JSON.stringify({ ids: result.ids, total: result.total, state: result.state, revision: result.revision }));
`;

describe("the Engine as a package", () => {
  it("gives a plain consumer the result the core gets for the same shelf", () => {
    const stored = {
      schemaVersion: 2,
      shelves: [
        {
          id: "s-mixed",
          title: "Mixed",
          limit: 8,
          sort: "source_order",
          source: {
            type: "composite",
            combine: "union",
            sources: [
              { type: "builtin", sourceId: "pinned_games", limit: 2 },
              {
                type: "filter",
                filter: { filterGroup: { mode: "and", items: [{ type: "installed" }] } },
                sort: "playtime",
              },
            ],
          },
        },
      ],
    };
    const shelf = ((migrate(stored) as Doc).shelves as Parameters<typeof engineRequest>[0][])[0];
    const request = engineRequest(shelf, {
      seed: 5,
      clock: REFERENCE_CLOCK,
      definitions: OFFICIAL,
      nameSort: NAME_SORT,
    });
    const snapshot = referenceSnapshot();
    if (!request) throw new Error("no request");
    const ours = resolve(request, snapshot);
    const input = JSON.stringify({
      request,
      snapshot: { ...snapshot, cells: [...snapshot.cells].map(([f, rows]) => [f, [...rows]]) },
    });
    const theirs = JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "-e", CONSUMER], {
        input,
        cwd: import.meta.dirname,
      }).toString(),
    );
    expect(ours.ids.length).toBe(8);
    expect(theirs).toEqual({
      ids: ours.ids,
      total: ours.total,
      state: ours.state,
      revision: ours.revision,
    });
  });
});
