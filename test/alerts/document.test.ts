import { describe, expect, it } from "vitest";
import { CATEGORIES, resetAll } from "../../src/settings/categories";
import { fieldsOf, parseSettings, scalarBag, TABLE } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { sanitizeInBackend } from "../support/backend";

const parse = (raw: unknown): Doc => parseSettings(raw).document as Doc;

const raw = {
  schemaVersion: 3,
  alerts: [
    { name: "No id", target: { kind: "shelf", id: "s1" } },
    { id: "odd", target: { kind: "profile", id: "p1" } },
    {
      id: "al_1",
      name: `  ${"n".repeat(90)}  `,
      target: { kind: "savedFilter", id: "f1" },
      condition: { filter: "installed" },
      leaving: true,
    },
  ],
};

describe("alerts in the settings document", () => {
  it("start empty and on, in their own category after the saved filters", () => {
    const doc = parse({});
    expect(doc.alerts).toEqual([]);
    expect(doc.alertsEnabled).toBe(true);
    expect(resetAll({ ...doc, alerts: [{ id: "x" }] }).alerts).toEqual([]);
    expect(CATEGORIES.indexOf("alerts")).toBe(CATEGORIES.indexOf("saved_filters") + 1);
    expect(fieldsOf("account")).toContain("alerts");
    expect(fieldsOf("syncList")).toContain("alerts");
    expect(TABLE.fields.alertsEnabled?.category).toBe("alerts");
    expect(scalarBag(doc)).toHaveProperty("alertsEnabled", true);
  });

  it("drop an alert without an id or a known target, and cut the name at 64", () => {
    const alerts = parse(raw).alerts as Doc[];
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "al_1",
      name: "n".repeat(64),
      enabled: true,
      leaving: true,
      condition: { filter: "installed" },
      target: { kind: "savedFilter", id: "f1" },
    });
  });

  it("read the same on both sides", () => {
    const once = parse(raw);
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(once);
    expect(parse(sanitizeInBackend([once])[0])).toEqual(once);
  });
});
