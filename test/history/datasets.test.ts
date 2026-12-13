import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dataset } from "@shelveslabs/data";
import { describe, expect, it } from "vitest";
import { HISTORY_DATASETS } from "../../src/history/datasets";

interface Fixtures {
  readonly ids: string[];
  readonly values: Record<string, { valid: unknown[]; invalid: unknown[] }>;
  readonly joins: { dataset: string; stored: unknown; incoming: unknown; joined: unknown }[];
}

const FIXTURES = JSON.parse(
  readFileSync(join(__dirname, "../fixtures/history/datasets.json"), "utf8"),
) as Fixtures;

const byId = new Map<string, Dataset>(HISTORY_DATASETS.map((d) => [d.id, d]));
const known = (id: string) => byId.get(id) as Dataset;

describe("the history's datasets", () => {
  it("are the ones the backend declares, each account's but the earlier line's copy", () => {
    expect(HISTORY_DATASETS.map((d) => d.id)).toEqual(FIXTURES.ids);
    const deviceOnly = HISTORY_DATASETS.filter((d) => d.scope !== "account").map((d) => d.id);
    expect(deviceOnly).toEqual(["ds.earlier"]);
    expect(known("ds.rewind").section).toBe("archives");
  });

  it("take and refuse the values the backend takes and refuses", () => {
    for (const [id, { valid, invalid }] of Object.entries(FIXTURES.values)) {
      expect(valid.every((value) => known(id).validate(value))).toBe(true);
      expect(invalid.filter((value) => known(id).validate(value))).toEqual([]);
    }
  });

  it("join two devices' documents as the backend does", () => {
    for (const join of FIXTURES.joins) {
      const merge = known(join.dataset).reconcile.merge;
      expect(merge(join.stored, join.incoming)).toEqual(join.joined);
      expect(merge(undefined, join.joined)).toEqual(join.joined);
    }
  });
});
