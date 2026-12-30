import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  declaredFields,
  defaultSettings,
  detectCategories,
  fieldsOf,
  mergeCategories,
  migrate,
  parseSettings,
  pickCategories,
  resetAll,
  resetCategories,
  stamp,
  TABLE,
} from "../../src/settings/model";
import { KEPT_ON_APPLY } from "../../src/profiles/profiles";
import { sanitizeInBackend } from "../support/backend";
import type { Doc, Stored } from "../../src/settings/values";

const DEVICE = "00000000000000aa";
const OTHER = "00000000000000bb";
const DAY = 86_400_000;
const parse = (raw: unknown): Doc => parseSettings(raw).document as Doc;
const shelf = (id: string, fields: Doc = {}): Doc => ({
  id,
  title: id,
  source: { type: "tab", tab: "all" },
  ...fields,
});
const smart = (id: string, fields: Doc = {}): Doc => ({
  id,
  title: id,
  mode: "quick_play",
  ...fields,
});
const pin = (appId: number, fields: Doc = {}): Doc => ({
  id: `pin:${appId}`,
  appId,
  rank: 1,
  updatedAt: 10,
  deviceId: DEVICE,
  ...fields,
});
const tableDefaults = (): Doc =>
  Object.fromEntries(
    Object.entries(TABLE.fields)
      .filter(([, rule]) => rule.default !== undefined)
      .map(([name, rule]) => [name, rule.default]),
  );

describe("settings model", () => {
  it("declares every field of the table, each in one category but the not-exported", () => {
    expect([...declaredFields()].sort()).toEqual(Object.keys(TABLE.fields).sort());
    for (const [name, rule] of Object.entries(TABLE.fields)) {
      if (rule.classes?.includes("notExported")) expect(rule.category, name).toBeUndefined();
      else expect(CATEGORIES, name).toContain(rule.category);
    }
  });

  it("takes every default from the one table, on both sides", () => {
    expect(defaultSettings()).toEqual(tableDefaults());
    expect(resetAll({ ...defaultSettings(), shelves: [shelf("s")], hideRecents: true })).toEqual(
      tableDefaults(),
    );
    expect(sanitizeInBackend([{}])[0]).toEqual(tableDefaults());
    expect(defaultSettings().enabled).toBe(false);
    expect((parse({ shelves: [shelf("s")] }).shelves as Doc[])[0].limit).toBe(20);
    const settings = join(import.meta.dirname, "..", "..", "src", "settings");
    for (const file of readdirSync(settings)) {
      expect(readFileSync(join(settings, file), "utf8"), file).not.toMatch(/\b20\b/);
    }
  });

  it("gives no optional field a value", () => {
    const optional = Object.keys(TABLE.fields).filter(
      (name) => TABLE.fields[name]?.default === undefined,
    );
    const doc = parse({});
    expect(optional.filter((name) => name in doc)).toEqual([
      "schemaVersion",
      "syncTombstones",
      "preferencesUpdatedAt",
    ]);
  });

  it("declares the field classes once", () => {
    expect(fieldsOf("syncList")).toEqual([
      "shelves",
      "smartShelves",
      "savedFilters",
      "savedSmartFilters",
      "alerts",
      "pinnedGames",
      "gameQueue",
      "gameTags",
      "profiles",
    ]);
    expect(fieldsOf("account")).toEqual(
      expect.arrayContaining(["pinnedGames", "gameQueue", "gameTags"]),
    );
    expect(fieldsOf("localOnly")).toEqual(
      expect.arrayContaining(["setupWizardSeen", "betaChannelEnabled", ...fieldsOf("deviceLocal")]),
    );
    expect(fieldsOf("notExported")).toEqual([
      "cloudSyncKeepLatestOnly",
      "nativeIntegrationsEnabled",
      "nativeIntegrationAreas",
      "nativeIntegrationsConsented",
      "accountSettings",
    ]);
    expect(fieldsOf("bookkeeping")).toEqual([
      "schemaVersion",
      "syncTombstones",
      "preferencesUpdatedAt",
    ]);
  });

  it("keeps the first of repeated shelf and smart shelf ids", () => {
    const doc = parse({
      shelves: [shelf("a"), shelf("a", { title: "again" }), shelf("b")],
      smartShelves: [smart("m"), smart("m", { title: "again" })],
    });
    expect((doc.shelves as Doc[]).map((s: Doc) => [s.id, s.title])).toEqual([
      ["a", "a"],
      ["b", "b"],
    ]);
    expect((doc.smartShelves as Doc[]).map((s: Doc) => s.title)).toEqual(["m"]);
  });

  it("backfills clock 1 and reads the same document twice", () => {
    const once = parse({ shelves: [shelf("s")], profiles: [{ id: "p", name: "P", snapshot: {} }] });
    expect((once.shelves as Doc[])[0].updatedAt).toBe(1);
    expect((once.profiles as Doc[])[0].updatedAt).toBe(1);
    expect(once.syncTombstones).toEqual({});
    expect(once.preferencesUpdatedAt).toBe(1);
    expect(parse(once)).toEqual(once);
  });

  it("stamps changed entities and tombstones, and the preferences only on a change", () => {
    const now = 100 * DAY;
    const previous = {
      globalLogoSize: 100,
      preferencesUpdatedAt: 5,
      shelves: [shelf("edit", { updatedAt: 1 }), shelf("keep", { updatedAt: 2 }), shelf("gone")],
      syncTombstones: { back: 3, old: now - 61 * DAY },
    };
    const next = {
      ...previous,
      shelves: [
        shelf("edit", { title: "B", updatedAt: 1 }),
        shelf("keep", { updatedAt: 2 }),
        shelf("new"),
        shelf("back"),
      ],
    };
    const stamped = stamp(previous, next, now, DEVICE) as Doc;
    expect((stamped.shelves as Doc[]).map((s: Doc) => s.updatedAt)).toEqual([now, 2, now, now]);
    expect(stamped.syncTombstones).toEqual({ gone: now });
    expect(stamped.preferencesUpdatedAt).toBe(5);
    expect(
      stamp(previous, { ...previous, globalLogoSize: 120 }, now, DEVICE).preferencesUpdatedAt,
    ).toBe(now);
    expect(stamp(previous, previous, now, DEVICE).preferencesUpdatedAt).toBe(5);
  });

  it("migrates versions 0 to 2 to 3 once and leaves a newer one untouched", () => {
    for (const version of [undefined, 0, 1, 2]) {
      const once = migrate({ schemaVersion: version, shelves: [shelf("a")], smartShelves: [] });
      expect(once.schemaVersion).toBe(3);
      expect(migrate(once)).toEqual(once);
    }
    const newer = {
      schemaVersion: 4,
      shelves: [shelf("a"), shelf("a")],
      smartShelves: [smart("m")],
    };
    expect(migrate(newer)).toEqual(newer);
  });

  it("adds the hidden-games condition to version-1 smart shelves", () => {
    const hidden = { type: "hidden", params: { mode: "include" } };
    const doc = migrate({
      schemaVersion: 1,
      smartShelves: [
        smart("plain"),
        smart("deep", {
          filterGroup: {
            items: [
              {
                type: "merge",
                params: { items: [{ type: "merge", params: { items: [hidden] } }] },
              },
            ],
          },
        }),
        smart("or", {
          filterGroup: { mode: "or", items: [{ type: "installed" }, { type: "favorites" }] },
        }),
        smart("malformed", { filterGroup: { mode: "and", items: "installed" } }),
        smart("clock", { updatedAt: 50, filterGroup: { items: [{ type: "installed" }] } }),
      ],
    });
    const exclude = { filter: "hidden", options: { mode: "exclude" } };
    const [plain, deep, or, malformed, clock] = doc.smartShelves as Doc[];
    expect(plain.condition).toEqual({ match: "all", conditions: [exclude] });
    expect(JSON.stringify(deep.condition)).not.toContain("exclude");
    expect(or.condition).toEqual({
      match: "all",
      conditions: [
        { match: "any", conditions: [{ filter: "installed" }, { filter: "favorites" }] },
        exclude,
      ],
    });
    expect(malformed).not.toHaveProperty("condition");
    expect([plain.updatedAt, deep.updatedAt, malformed.updatedAt, clock.updatedAt]).toEqual([
      2, 1, 1, 51,
    ]);
  });

  it("adds no condition to a version-2 smart shelf", () => {
    expect(migrate({ schemaVersion: 2, smartShelves: [smart("m")] }).smartShelves).toEqual([
      { ...smart("m"), updatedAt: 1 },
    ]);
  });

  it("carries the earlier name of the theme setting below version 3", () => {
    const earlier = parse({ schemaVersion: 2, forceCssLoaderThemes: true });
    expect(earlier.forceThemeCss).toBe(true);
    expect(earlier).not.toHaveProperty("forceCssLoaderThemes");
    expect(parse({ schemaVersion: 2, forceCssLoaderThemes: "yes" }).forceThemeCss).toBe(false);
    expect(parse({ schemaVersion: 3, forceThemeCss: true }).forceThemeCss).toBe(true);
    const kept = sanitizeInBackend([{ schemaVersion: 2, forceCssLoaderThemes: true }])[0] as Doc;
    expect(parse(kept).forceThemeCss).toBe(true);
  });

  it("keeps an undeclared field as an unknown one, on both sides", () => {
    const raw = { schemaVersion: 3, rewindOrientation: "vertical" };
    expect(parse(raw).rewindOrientation).toBe("vertical");
    expect((sanitizeInBackend([raw])[0] as Doc).rewindOrientation).toBe("vertical");
  });

  it("turns a shelf on the recent tab into a filter source on both sides", () => {
    const raw = { shelves: [shelf("s", { source: { type: "tab", tab: "recent" } })] };
    const recent = { type: "filter", filter: { sort: "recent" } };
    expect((parse(raw).shelves as Doc[])[0].source).toEqual(recent);
    expect(((sanitizeInBackend([raw])[0] as Doc).shelves as Doc[])[0].source).toEqual(recent);
  });

  it("reads 1 and 0 as flags, null as unset, and keeps unknown keys", () => {
    const doc = parse({
      schemaVersion: 3,
      nothing: null,
      extra: 1,
      globalLogoSize: null,
      shelves: [
        shelf("s", {
          enabled: 0,
          logoSize: null,
          extra: 2,
          visibility: { rules: [{ kind: "k", x: 3 }] },
        }),
      ],
      smartShelves: [
        smart("m", { hidden: 1, limit: null, extra: 4, condition: { filter: "f", negate: 1 } }),
      ],
      savedSmartFilters: [{ id: "f", name: "F", mode: "m", sortReverse: 1, limit: null }],
      profiles: [{ id: "p", name: "P", snapshot: {}, trigger: null }],
    });
    expect((doc.shelves as Doc[])[0]).toMatchObject({
      enabled: false,
      extra: 2,
      visibility: { rules: [{ kind: "k", x: 3 }] },
    });
    expect((doc.shelves as Doc[])[0]).not.toHaveProperty("logoSize");
    expect((doc.smartShelves as Doc[])[0]).toMatchObject({
      hidden: true,
      extra: 4,
      condition: { filter: "f", negate: true },
    });
    expect((doc.smartShelves as Doc[])[0]).not.toHaveProperty("limit");
    expect((doc.savedSmartFilters as Doc[])[0].sortReverse).toBe(true);
    expect((doc.profiles as Doc[])[0]).not.toHaveProperty("trigger");
    expect(doc).toMatchObject({ nothing: null, extra: 1 });
    expect(doc).not.toHaveProperty("globalLogoSize");
    expect(parseSettings(doc).issues).toEqual([]);
  });

  it("keeps every shelf when one does not fit, and reports where", () => {
    const { document, issues } = parseSettings({
      enabled: true,
      shelves: [shelf("a"), shelf("b"), shelf("c", { sort: 7 }), shelf("d"), shelf("e")],
    });
    expect((document.shelves ?? []).map((s) => s.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(document.enabled).toBe(true);
    expect(issues).toEqual(["shelves.2.sort"]);
  });

  it("gives the held document, or the defaults, for a value that is not one", () => {
    const held = parse({ enabled: true });
    expect(parseSettings([1, 2], held).document).toBe(held);
    expect(parseSettings("text").document).toEqual(migrate(defaultSettings()));
  });

  it("keeps every field of profiles and saved filters through the backend", () => {
    const raw = {
      schemaVersion: 3,
      profiles: [
        {
          id: "p",
          updatedAt: 9,
          name: "Docked",
          createdAt: "2026-09-01T10:00:00.000Z",
          snapshot: { enabled: true, globalLogoSize: null },
          trigger: { mode: "any", rules: [{ kind: "charging" }] },
          hidden: true,
          linkShelves: true,
        },
      ],
      savedFilters: [{ id: "f", updatedAt: 7, name: "Couch", condition: { filter: "installed" } }],
      savedSmartFilters: [
        { id: "s", updatedAt: 8, name: "S", mode: "quick_play", smartParams: { n: 1 }, limit: 5 },
      ],
    };
    const once = parse(raw);
    const again = parse(sanitizeInBackend([once])[0]);
    expect(again).toEqual(once);
    expect((once.profiles as Doc[])[0]).toEqual({ ...raw.profiles[0] });
    expect((once.savedFilters as Doc[])[0]).toEqual(raw.savedFilters[0]);
  });

  it("keeps a holiday rule's date ranges on both sides, and no other record in a rule", () => {
    const tree = {
      mode: "any",
      rules: [
        { kind: "holiday", ranges: [{ start: "12-20", end: "12-31", note: "x" }, { start: 1 }] },
        { kind: "dayOfWeek", days: [1, { start: "12-20", end: "12-31" }] },
      ],
    };
    const doc = parse({ shelves: [shelf("a", { visibility: tree })] });
    expect(((doc.shelves as Doc[])[0].visibility as Doc).rules).toEqual([
      { kind: "holiday", ranges: [{ start: "12-20", end: "12-31" }] },
      { kind: "dayOfWeek", days: [1] },
    ]);
    expect(parse(sanitizeInBackend([{ shelves: [shelf("a", { visibility: tree })] }])[0])).toEqual(
      doc,
    );
  });

  it("clamps, unsets and caps the same way on both sides", () => {
    const raw = {
      globalLogoSize: 500,
      globalDescriptionScale: 50,
      screensaverLogoPosition: "diagonal",
      notificationsDisabledAreas: Array.from({ length: 20 }, (_, i) => `${"a".repeat(40)}${i}`),
      shelves: [
        shelf("a", { title: "   " }),
        shelf("b", { title: { text: "x" }, limit: 500 }),
        shelf("c", { title: "T".repeat(80), limit: undefined }),
      ],
      smartShelves: [smart("m", { title: "  " })],
    };
    const doc = parse(raw);
    expect([doc.globalLogoSize, doc.globalDescriptionScale, doc.screensaverLogoPosition]).toEqual([
      200,
      100,
      "left",
    ]);
    expect(doc.notificationsDisabledAreas).toHaveLength(16);
    expect((doc.notificationsDisabledAreas as Doc[])[0]).toHaveLength(32);
    expect((doc.shelves as Doc[]).map((s: Doc) => [s.title, s.limit])).toEqual([
      ["Shelf", 20],
      ["Shelf", 100],
      ["T".repeat(64), 20],
    ]);
    expect((doc.smartShelves as Doc[])[0].title).toBe("Shelf");
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(doc);
  });

  it("keeps the native areas as short unique texts, alike on both sides, and never exports them", () => {
    const raw = {
      nativeIntegrationsEnabled: 1,
      nativeIntegrationAreas: ["quick-settings", "quick-settings", 3, "x".repeat(40)],
      nativeIntegrationsConsented: "quick-settings",
    };
    const { document, issues } = parseSettings(raw);
    const doc = document as Doc;
    expect(doc.nativeIntegrationsEnabled).toBe(true);
    expect(doc.nativeIntegrationAreas).toEqual(["quick-settings"]);
    expect(doc.nativeIntegrationsConsented).toEqual([]);
    expect(issues.length).toBeGreaterThan(0);
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(doc);
    for (const field of [
      "nativeIntegrationsEnabled",
      "nativeIntegrationAreas",
      "nativeIntegrationsConsented",
    ])
      expect(fieldsOf("notExported")).toContain(field);
    expect(KEPT_ON_APPLY).toContain("nativeIntegrationsConsented");
  });

  it("keeps a shelf's own discount badge modes only as one of the four, alike on both sides", () => {
    const modes = ["percent", "price", "both", "percent_price"];
    const raw = {
      shelves: [
        ...modes.map((mode) =>
          shelf(mode, { discountBadgeMode: mode, discountBadgeFocusMode: mode }),
        ),
        shelf("odd", { discountBadgeMode: "half", discountBadgeFocusMode: 2 }),
      ],
      smartShelves: [smart("m", { discountBadgeMode: "half" })],
    };
    const doc = parse(raw);
    const shelves = doc.shelves as Doc[];
    expect(shelves.map((s) => [s.discountBadgeMode, s.discountBadgeFocusMode])).toEqual([
      ...modes.map((mode) => [mode, mode]),
      [undefined, undefined],
    ]);
    expect((doc.smartShelves as Doc[])[0].discountBadgeMode).toBe("half");
    const sanitized = sanitizeInBackend([raw])[0] as Doc;
    expect((sanitized.shelves as Doc[])[4]).not.toHaveProperty("discountBadgeMode");
    expect(parse(sanitized)).toEqual(doc);
  });

  it("keeps the recap's shelf type and year, alike on both sides, and adds neither", () => {
    const raw = {
      shelves: [
        shelf("year", { kind: "rewind", year: 2026 }),
        shelf("plain"),
        shelf("odd", { kind: "recap", year: 2026.5 }),
        shelf("far", { kind: "rewind", year: 12026 }),
        shelf("text", { kind: "rewind", year: "2026" }),
      ],
    };
    const document = parse(raw);
    const shelves = document.shelves as Doc[];
    const read = shelves.map((s) => [s.kind, s.year]);
    expect(read).toEqual([
      ["rewind", 2026],
      [undefined, undefined],
      [undefined, undefined],
      ["rewind", undefined],
      ["rewind", undefined],
    ]);
    expect(shelves[1]).not.toHaveProperty("kind");
    expect(shelves[1]).not.toHaveProperty("year");
    expect(parseSettings(raw).issues).toEqual([
      "shelves.2.kind",
      "shelves.2.year",
      "shelves.3.year",
      "shelves.4.year",
    ]);
    const sanitized = sanitizeInBackend([raw])[0] as Doc;
    expect((sanitized.shelves as Doc[]).map((s) => [s.kind, s.year])).toEqual(read);
    expect(parse(sanitized)).toEqual(document);
    expect(parse(document)).toEqual(document);
  });

  it("reads a random hold as whole hours up to a week, alike on both sides", () => {
    const holds = [undefined, 0, 6, 500, -3, 2.5, "6"];
    const raw = {
      shelves: holds.map((h, i) => shelf(`s${i}`, { randomHoldHours: h })),
      smartShelves: holds.map((h, i) => smart(`m${i}`, { randomHoldHours: h })),
    };
    const doc = parse(raw);
    const expected = [undefined, 0, 6, 168, 0, 2, undefined];
    expect((doc.shelves as Doc[]).map((s) => s.randomHoldHours)).toEqual(expected);
    expect((doc.smartShelves as Doc[]).map((s) => s.randomHoldHours)).toEqual(expected);
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(doc);
  });

  it("reads the unlimited flag beside the limit, alike on both kinds and both sides", () => {
    const given = [undefined, true, false, 1, 0, "yes", 2, null];
    const read = [undefined, true, false, true, false, undefined, undefined, undefined];
    const entries = (make: typeof shelf) =>
      given.map((unlimited, i) => make(`e${i}`, { limit: 30, ...(i === 0 ? {} : { unlimited }) }));
    const raw = { shelves: entries(shelf), smartShelves: entries(smart) };
    const { document, issues } = parseSettings(raw);
    const sanitized = parse(sanitizeInBackend([raw])[0]);
    for (const list of ["shelves", "smartShelves"]) {
      const rows = (document as Doc)[list] as Doc[];
      expect(rows.map((s) => s.unlimited)).toEqual(read);
      expect(rows.map((s) => s.limit)).toEqual(given.map(() => 30));
      expect(rows[0]).not.toHaveProperty("unlimited");
      expect(rows[7]).not.toHaveProperty("unlimited");
      expect(issues.filter((at) => at.startsWith(`${list}.`))).toEqual([
        `${list}.5.unlimited`,
        `${list}.6.unlimited`,
      ]);
    }
    expect(sanitized).toEqual(document);
    expect(parse(document)).toEqual(document);
  });

  it("takes no value of the limit for none, on both sides", () => {
    const raw = {
      shelves: [0, null, 500, "Infinity"].map((limit, i) => shelf(`s${i}`, { limit })),
    };
    const document = parse(raw);
    expect((document.shelves as Doc[]).map((s) => [s.limit, s.unlimited])).toEqual([
      [1, undefined],
      [20, undefined],
      [100, undefined],
      [20, undefined],
    ]);
    expect(parse(sanitizeInBackend([raw])[0])).toEqual(document);
  });

  it("drops profiles without an id, a name or an object snapshot", () => {
    const doc = parse({
      profiles: [
        { id: "a", name: "A", snapshot: {} },
        { name: "No id", snapshot: {} },
        { id: "c", snapshot: {} },
        { id: "d", name: "D", snapshot: [1] },
      ],
    });
    expect((doc.profiles as Doc[]).map((p: Doc) => p.id)).toEqual(["a"]);
  });

  it("keeps at most 20 usable rules of scalar parameters", () => {
    const rules = [
      { start: 1 },
      { kind: "k", value: { nested: true } },
      { kind: "d", days: Array.from({ length: 40 }, (_, i) => i) },
    ];
    const tree = (
      parse({
        shelves: [
          shelf("s", {
            visibility: {
              mode: "both",
              rules: [...rules, ...Array.from({ length: 22 }, (_, i) => ({ kind: `r${i}` }))],
            },
          }),
        ],
      }).shelves as Doc[]
    )[0].visibility;
    expect((tree as Doc).mode).toBe("any");
    expect((tree as Doc).rules).toHaveLength(20);
    expect(((tree as Doc).rules as Doc[])[0]).toEqual({ kind: "k" });
    expect(((tree as Doc).rules as Doc[])[1].days).toHaveLength(32);
  });

  it("keeps the rule values no editor writes as they are stored", () => {
    const rules = [
      { kind: "dayOfWeek", days: 4 },
      { kind: "timeWindow", start: "soon", end: "17" },
      { kind: "season", season: ["autumn"] },
      { kind: "highCpu", above: "high" },
      { kind: "libraryAvailable", libraryId: 5 },
      { kind: "bluetoothConnected", mac: 112233 },
    ];
    const tree = (parse({ shelves: [shelf("s", { visibility: { rules } })] }).shelves as Doc[])[0]
      .visibility;
    expect((tree as Doc).rules).toEqual(rules);
  });

  it("keeps the per-account record by shape", () => {
    const buckets = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        i.toString(16).padStart(16, "0"),
        { shelves: [], globalLogoSize: 90 },
      ]),
    );
    const record = parse({
      accountSettings: { owner: "a".repeat(15), mode: "private", buckets },
    }).accountSettings;
    expect(record).not.toHaveProperty("owner");
    expect(record).not.toHaveProperty("mode");
    expect(Object.keys((record as Doc).buckets as Doc)).toHaveLength(16);
    expect(((record as Doc).buckets as Record<string, Doc>)["0000000000000000"]).toEqual({
      shelves: [],
    });
  });

  it("keeps valid clocks as their whole part and backfills the others", () => {
    const clocks = [-1, 2.7, "5", true];
    const raw = {
      schemaVersion: 2,
      shelves: clocks.map((updatedAt, i) => shelf(`s${i}`, { updatedAt })),
      smartShelves: clocks.map((updatedAt, i) => smart(`m${i}`, { updatedAt })),
      pinnedGames: clocks.map((updatedAt, i) => pin(i + 1, { updatedAt })),
    };
    for (const list of ["shelves", "smartShelves", "pinnedGames"]) {
      expect(
        (parse(raw)[list] as Doc[]).map((e: Doc) => e.updatedAt),
        list,
      ).toEqual([1, 2, 1, 1]);
      const sanitized = (sanitizeInBackend([raw])[0] as Doc)[list];
      expect(
        (sanitized as Doc[]).map((e: Doc) => e.updatedAt),
        list,
      ).toEqual([undefined, 2, undefined, undefined]);
    }
  });

  it("keeps unknown fields within the backend's bounds", () => {
    const raw: Doc = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`extra${i}`, i]));
    raw.huge = "x".repeat(70_000);
    raw["k".repeat(65)] = 1;
    raw.shelves = [shelf("s", { visibility: { mode: "any", rules: [] } })];
    const doc = parse(raw);
    expect(Object.keys(doc).filter((key) => key.startsWith("extra"))).toHaveLength(64);
    expect(doc).not.toHaveProperty("huge");
    expect(doc).not.toHaveProperty("k".repeat(65));
    expect((doc.shelves as Doc[])[0]).not.toHaveProperty("visibility");
  });

  it("declares what the table holds", () => {
    expect(new Set(declaredFields())).toEqual(new Set(Object.keys(TABLE.fields)));
  });

  it("picks, merges, resets and detects categories", () => {
    const doc = {
      shelves: [shelf("s")],
      allShelvesOrder: ["s"],
      globalLogoSize: 140,
      accountSettings: { owner: "o" },
    };
    const payload = {
      globalLogoSize: 90,
      screensaverDwellSeconds: 30,
      unknown: true,
      accountSettings: {},
    };
    expect(pickCategories(doc, ["shelves"])).toEqual({
      shelves: doc.shelves,
      allShelvesOrder: ["s"],
    });
    expect(mergeCategories(doc, payload, ["visual_global"])).toEqual({
      ...doc,
      globalLogoSize: 90,
    });
    const reset = resetCategories({ ...doc, globalLogoSize: 140 }, ["shelves", "visual_global"]);
    expect(reset).toMatchObject({
      shelves: [],
      allShelvesOrder: [],
      accountSettings: { owner: "o" },
    });
    expect(reset).not.toHaveProperty("globalLogoSize");
    expect(detectCategories(payload)).toEqual(["visual_global", "screensaver"]);
    expect(detectCategories({ state: payload })).toEqual(["visual_global", "screensaver"]);
  });

  it("removes no shelf or smart shelf over a malformed value", () => {
    const base = {
      shelves: [0, 1, 2, 3, 4].map((i) => shelf(`s${i}`)),
      smartShelves: [0, 1, 2].map((i) => smart(`m${i}`)),
    };
    const broken: Doc[] = [
      { limit: 500, sort: 7, title: { x: 1 }, logoSize: "big" },
      { source: "nowhere", visibility: [1], enabled: null },
      {
        source: { type: "composite", combine: "union", sources: "x" },
        filterGroup: { items: { type: "installed" } },
      },
    ];
    for (const fields of broken) {
      const doc = structuredClone(base);
      Object.assign(doc.shelves[2] as Doc, fields);
      Object.assign(doc.smartShelves[1] as Doc, fields);
      const read = parse(doc);
      expect([(read.shelves as Doc[]).length, (read.smartShelves as Doc[]).length]).toEqual([5, 3]);
      const sanitized = sanitizeInBackend([doc])[0] as Doc;
      expect([
        (sanitized.shelves as Doc[]).length,
        (sanitized.smartShelves as Doc[]).length,
      ]).toEqual([5, 3]);
    }
  });

  it("keeps each source's own pick and the joined-result filter only inside a composite", () => {
    const children = [
      { type: "tab", tab: "a", sort: "recent", sortReverse: true, limit: 3 },
      { type: "tab", tab: "b", sort: "manual", manualOrder: [7, 3, "x"], limit: 0 },
      { type: "tab", tab: "c", sort: ["playtime", "alphabetical"], limit: -1 },
      { type: "tab", tab: "d", sort: "", limit: 2.5 },
    ];
    const postFilter = {
      match: "all",
      conditions: [{ filter: "genres", options: { genres: ["RPG"] } }],
    };
    const raw = {
      schemaVersion: 3,
      shelves: [
        shelf("s", {
          source: { type: "composite", combine: "union", sources: children, postFilter },
        }),
        shelf("t", { source: { type: "tab", tab: "x", limit: 3, postFilter } }),
      ],
    };
    const doc = parse(raw);
    const read = (doc.shelves as Doc[])[0].source;
    expect((read as Doc).postFilter).toEqual(postFilter);
    expect(
      ((read as Doc).sources as Doc[]).map((c: Doc) => [
        c.sort,
        c.sortReverse,
        c.limit,
        c.manualOrder,
      ]),
    ).toEqual([
      ["recent", true, 3, undefined],
      ["manual", undefined, undefined, [7, 3]],
      [["playtime", "alphabetical"], undefined, undefined, undefined],
      [undefined, undefined, 2.5, undefined],
    ]);
    expect((doc.shelves as Doc[])[1].source).toEqual({ type: "tab", tab: "x" });
    expect(parse(sanitizeInBackend([doc])[0])).toEqual(doc);
  });

  it("keeps a smart shelf on a recipe no registry knows, on both sides", () => {
    const raw = {
      smartShelves: [smart("m", { mode: "plugin_recipe", limit: 7, smartParams: { a: 1 } })],
    };
    const read = (parse(raw).smartShelves as Doc[])[0];
    expect(read).toMatchObject({ mode: "plugin_recipe", limit: 7, smartParams: { a: 1 } });
    expect(((sanitizeInBackend([raw])[0] as Doc).smartShelves as Doc[])[0]).toMatchObject({
      mode: "plugin_recipe",
      limit: 7,
    });
  });

  it("adds no absent field and leaves no null", () => {
    const raw = {
      activeProfileName: null,
      globalLogoSize: null,
      shelves: [shelf("s", { sort: null, logoSize: null })],
    };
    const doc = parse(raw);
    for (const name of [
      "activeProfileName",
      "globalLogoSize",
      "cloudSyncLastSyncedAt",
      "screensaverIdleBackupAcSec",
    ]) {
      expect(doc, name).not.toHaveProperty(name);
    }
    expect((doc.shelves as Doc[])[0]).not.toHaveProperty("sort");
    expect((doc.shelves as Doc[])[0]).not.toHaveProperty("logoSize");
  });

  it("leaves out malformed game-list entries and keeps the caps", () => {
    const doc = parse({
      pinnedGames: [
        pin(440, { deviceId: undefined }),
        { ...pin(440), id: "pin:441" },
        pin(0),
        pin(442, { rank: "1" }),
        pin(443, { rank: 2 }),
        pin(444),
        pin(443, { rank: 9 }),
      ],
      gameQueue: Array.from({ length: 250 }, (_, i) => ({
        ...pin(i + 1, { rank: i }),
        id: `queue:${i + 1}`,
      })),
      gameTags: [
        {
          id: "tags:5",
          appId: 5,
          tags: ["  Story ", "story", "Comfort", "", "x".repeat(50)],
          updatedAt: 1,
          deviceId: DEVICE,
        },
      ],
    });
    expect((doc.pinnedGames as Doc[]).map((e: Doc) => [e.appId, e.rank])).toEqual([
      [444, 1],
      [443, 2],
    ]);
    expect(doc.gameQueue).toHaveLength(200);
    expect((doc.gameTags as Doc[])[0].tags).toEqual(["Story", "Comfort", "x".repeat(40)]);
  });

  it("stamps game-list entries past their earlier stamps, with this device's id", () => {
    const now = 1_000;
    const previous = {
      cloudSyncEnabled: true,
      cloudSyncLastSyncedAt: now - 70 * DAY,
      pinnedGames: [
        pin(1, { updatedAt: 5_000 }),
        pin(2, { updatedAt: 6_000, deviceId: OTHER }),
        pin(3, { updatedAt: 7_000 }),
      ],
      syncTombstones: { "pin:9": 8_000 },
    };
    const next = {
      ...previous,
      pinnedGames: [
        pin(1, { rank: 2, updatedAt: 5_000 }),
        pin(2, { updatedAt: 6_000, deviceId: OTHER }),
        pin(9, { updatedAt: 0 }),
      ],
    };
    const stamped = stamp(previous, next, now, DEVICE) as Doc;
    expect((stamped.pinnedGames as Doc[]).map((e: Doc) => [e.updatedAt, e.deviceId])).toEqual([
      [5_001, DEVICE],
      [6_000, OTHER],
      [8_001, DEVICE],
    ]);
    expect(stamped.syncTombstones).toEqual({ "pin:3": 7_001 });
    const later = 200 * DAY;
    const old = {
      ...next,
      syncTombstones: { published: later - 61 * DAY, pending: later - 61 * DAY },
    };
    const syncing = { ...old, cloudSyncLastSyncedAt: later - 62 * DAY };
    expect(Object.keys(stamp(old, syncing, later, DEVICE).syncTombstones as Doc)).toEqual([
      "published",
      "pending",
    ]);
    const synced = { ...old, cloudSyncLastSyncedAt: later - 60 * DAY };
    expect(stamp(old, synced, later, DEVICE).syncTombstones).toEqual({});
    expect(
      stamp(old, { ...syncing, cloudSyncEnabled: false }, later, DEVICE).syncTombstones,
    ).toEqual({});
  });

  it("converts every earlier tree to a condition, once and without moving a clock", () => {
    const doc = migrate({
      schemaVersion: 2,
      shelves: [
        shelf("grouped", {
          updatedAt: 5,
          source: {
            type: "filter",
            filter: {
              installed: true,
              sort: "recent",
              filterGroup: { mode: "or", items: [{ type: "nonSteam", inverted: true }] },
            },
          },
        }),
        shelf("flat", {
          source: {
            type: "filter",
            filter: {
              favorites: true,
              hidden: false,
              nameIncludes: "a",
              minPlaytimeMinutes: 7,
              deckCompatibility: ["verified"],
              updatePending: false,
            },
          },
        }),
        shelf("none", { source: { type: "filter", filter: { sort: "alphabetical" } } }),
        shelf("child", {
          source: {
            type: "composite",
            combine: "union",
            sources: [{ type: "tab", tab: "a", childFilter: { mode: "and", items: [] } }],
            childFilter: {
              items: [
                {
                  type: "merge",
                  params: {
                    mode: "and",
                    items: [
                      { type: "merge", params: { mode: "or", items: [{ type: "installed" }] } },
                    ],
                  },
                },
              ],
            },
          },
        }),
      ],
      smartShelves: [smart("m", { updatedAt: 9, filterGroup: { mode: "and", items: "x" } })],
      savedFilters: [
        {
          id: "f",
          name: "F",
          group: { mode: "and", items: [{ type: "collection", params: { collectionId: "c" } }] },
        },
      ],
      savedSmartFilters: [
        {
          id: "s",
          name: "S",
          mode: "m",
          filterGroup: { mode: "or", items: [{ type: "installed", inverted: 1 }] },
        },
      ],
    });
    const [grouped, flat, none, child] = doc.shelves as Doc[];
    expect(grouped.updatedAt).toBe(5);
    expect((grouped.source as Stored).filter).toEqual({
      sort: "recent",
      condition: { match: "any", conditions: [{ filter: "nonSteam", negate: true }] },
    });
    expect(((flat.source as Stored).filter as Stored).condition).toEqual({
      match: "all",
      conditions: [
        { filter: "favorites" },
        { filter: "hidden", options: { mode: "exclude" } },
        { filter: "nameIncludes", options: { text: "a" } },
        { filter: "playtimeRange", options: { minHours: 7 / 60 } },
        { filter: "deckCompatibility", options: { levels: ["verified"] } },
        { filter: "updatePending", negate: true },
      ],
    });
    expect((none.source as Doc[]).filter).toEqual({ sort: "alphabetical" });
    expect(((child.source as Doc).sources as Doc[])[0]).toEqual({ type: "tab", tab: "a" });
    expect((child.source as Doc).childFilter).toEqual({
      match: "all",
      conditions: [
        { match: "all", conditions: [{ match: "any", conditions: [{ filter: "installed" }] }] },
      ],
    });
    expect(doc.smartShelves).toEqual([{ ...smart("m"), updatedAt: 9 }]);
    expect((doc.savedFilters as Doc[])[0]?.condition).toEqual({
      match: "all",
      conditions: [{ filter: "collection", options: { collectionId: "c" } }],
    });
    expect((doc.savedSmartFilters as Doc[])[0]?.condition).toEqual({
      match: "any",
      conditions: [{ filter: "installed", negate: true }],
    });
    expect(JSON.stringify(doc)).not.toMatch(/"(filterGroup|items|inverted|params|group)":/);
    expect(doc.schemaVersion).toBe(3);
  });

  it("leaves a version-3 document with conditions as it is, on both sides", () => {
    const group = {
      match: "any",
      conditions: [
        { filter: "installed", negate: true },
        { filter: "tag", options: { t: 1 } },
      ],
    };
    const doc = parse({
      schemaVersion: 3,
      shelves: [
        shelf("s", { updatedAt: 3, source: { type: "filter", filter: { condition: group } } }),
      ],
      smartShelves: [smart("m", { updatedAt: 4, condition: { match: "all", conditions: [] } })],
      savedFilters: [{ id: "f", name: "F", updatedAt: 5 }],
    });
    expect(migrate(doc)).toEqual(doc);
    expect(parse(sanitizeInBackend([doc])[0])).toEqual(doc);
    expect((((doc.shelves as Stored[])[0].source as Stored).filter as Stored).condition).toEqual(
      group,
    );
  });

  it("turns the children of a composite filter into its own conditions, with no earlier key left", () => {
    const doc = parse({
      schemaVersion: 2,
      savedFilters: [
        {
          id: "f",
          name: "F",
          group: {
            mode: "and",
            items: [
              {
                type: "weightedFilter",
                params: {
                  threshold: 2,
                  children: [
                    { type: "installed", weight: 2 },
                    {
                      type: "merge",
                      inverted: true,
                      params: { mode: "or", items: [{ type: "favorites" }] },
                    },
                    {
                      type: "exclusionGroup",
                      params: { children: [{ type: "hidden", params: { mode: "only" } }] },
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    });
    expect((doc.savedFilters as Doc[])[0].condition).toEqual({
      match: "all",
      conditions: [
        {
          filter: "weightedFilter",
          options: {
            threshold: 2,
            weights: [2, 1, 1],
            conditions: [
              { filter: "installed" },
              { match: "any", conditions: [{ filter: "favorites" }], negate: true },
              {
                filter: "exclusionGroup",
                options: { conditions: [{ filter: "hidden", options: { mode: "only" } }] },
              },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify((doc.savedFilters as Doc[])[0])).not.toMatch(
      /"(type|params|inverted|children|items)"/,
    );
  });

  it("keeps field conditions and a composite's own conditions as stored, on both sides", () => {
    const condition = {
      match: "all",
      conditions: [
        { field: "acme.length", operator: "between", value: [1, 10], negate: true },
        { field: "game.name", operator: "contains", value: "Quest", matchCase: true },
        { field: "acme.big", operator: "equals", value: { no: 1 } },
        {
          filter: "weightedFilter",
          options: {
            threshold: 1,
            conditions: [{ filter: "installed" }, { bad: 1 }],
            weights: [3, 4],
          },
        },
      ],
    };
    const doc = parse({
      schemaVersion: 3,
      shelves: [shelf("s", { updatedAt: 3, source: { type: "filter", filter: { condition } } })],
    });
    expect(
      ((((doc.shelves as Stored[])[0].source as Stored).filter as Stored).condition as Stored)
        .conditions,
    ).toEqual([
      { field: "acme.length", operator: "between", value: [1, 10], negate: true },
      { field: "game.name", operator: "contains", value: "Quest", matchCase: true },
      { field: "acme.big", operator: "equals" },
      {
        filter: "weightedFilter",
        options: { threshold: 1, conditions: [{ filter: "installed" }], weights: [3] },
      },
    ]);
    expect(parse(sanitizeInBackend([doc])[0])).toEqual(doc);
  });
});
