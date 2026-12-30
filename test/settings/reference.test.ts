import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  detectCategories,
  mergeCategories,
  migrate,
  parseSettings,
  pickCategories,
  resetCategories,
  stamp,
} from "../../src/settings/model";
import { sanitizeInBackend } from "../support/backend";
import { diffPaths, fixture, REFERENCE, settingsInputs } from "../support/reference";
import type { Doc } from "../../src/settings/values";

const parse = (raw: unknown): Doc => parseSettings(raw).document as Doc;
// The reference stores the earlier line's trees; the same document converted is what the core reads.
const converted = (doc: Doc): Doc =>
  migrate({ ...doc, schemaVersion: Math.min((doc.schemaVersion as number | undefined) ?? 0, 2) });

// Where this line reads every reference document differently, on purpose: the bindings default
// from the one table, the game lists that now live in the document, the alerts, the native
// integrations and the search's look this line adds, and each field the reference read as null
// left unset.
const CORRECTED = [
  "alerts",
  "alertsEnabled",
  "buttonBindings.cardHideRemove",
  "buttonBindings.cardHighlightToggle",
  "buttonBindings.cardQuickLaunch",
  "buttonBindings.navSearch",
  "buttonBindings.navSideNav",
  "contextSearchLook",
  "gameQueue",
  "gameTags",
  "nativeIntegrationAreas",
  "nativeIntegrationsConsented",
  "nativeIntegrationsEnabled",
  "pinnedGames",
  "recommendationWhyInHero",
  "recommendationWhyInMenu",
  "recommendationWhyOnCard",
];
// And past the bounds the backend keeps, unknown fields and an empty visibility tree left out.
const BOUNDED = [
  "k".repeat(65),
  "shelves.0.visibility",
  ...[64, 65, 66, 67, 68, 69].map((i) => `unknownField${i}`),
  "unknownHuge",
];

function earlierFiles(): [string, unknown][] {
  const root = join(REFERENCE, "inputs", "earlier", "folders");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  return walk(root)
    .filter((path) => path.includes("settings"))
    .flatMap((path): [string, unknown][] => {
      try {
        return [[relative(root, path), JSON.parse(readFileSync(path, "utf8"))]];
      } catch {
        return [];
      }
    });
}

function representative(): Doc {
  const documents = Object.fromEntries(settingsInputs()) as Record<string, Doc>;
  const byAccount = documents["v2-per-account"] as Doc;
  return {
    ...byAccount,
    ...(documents["unknown-fields"] as Doc),
    shelves: [
      ...(byAccount.shelves as Doc[]),
      ...((documents["sanitizer-ranges"] as Doc).shelves as Doc[]),
    ],
    profiles: [
      ...(byAccount.profiles as Doc[]),
      ...((documents["profiles-and-filters"] as Doc).profiles as Doc[]),
    ],
    savedFilters: (documents["profiles-and-filters"] as Doc).savedFilters,
    pinnedGames: [1, 2, 3].map((appId) => ({
      id: `pin:${appId}`,
      appId,
      rank: 4 - appId,
      updatedAt: appId,
      deviceId: "00000000000000aa",
    })),
    gameTags: [
      { id: "tags:7", appId: 7, tags: ["Comfort"], updatedAt: 1, deviceId: "00000000000000aa" },
    ],
  };
}

describe("the 3.x reference", () => {
  it("reads what the reference validated as it did, converted, apart from the corrections", () => {
    for (const [name, raw] of settingsInputs()) {
      const theirs = fixture<{ parsed: Doc; schemaValid: boolean }>(
        `results/settings/read/${name}.json`,
      );
      if (!theirs.schemaValid) continue;
      const nulls = Object.keys(theirs.parsed).filter((field) => theirs.parsed[field] === null);
      const bounded = name === "unknown-fields" ? BOUNDED : [];
      const corrected = [...CORRECTED, ...nulls, ...bounded].sort();
      expect(diffPaths(parse(raw), converted(theirs.parsed)).sort(), name).toEqual(corrected);
    }
  });

  it("keeps every entity the reference kept of what it could not validate", () => {
    for (const [name, raw] of settingsInputs()) {
      const theirs = fixture<{ parsed: Doc; schemaValid: boolean }>(
        `results/settings/read/${name}.json`,
      );
      if (theirs.schemaValid || name === "not-an-object") continue;
      const ours = parse(raw);
      for (const list of ["shelves", "smartShelves", "savedFilters"]) {
        // Ids are cut at 64 characters.
        const ids = (doc: Doc) =>
          ((doc[list] ?? []) as Doc[]).map((entity) => String(entity.id).slice(0, 64));
        expect(ids(ours), `${name} ${list}`).toEqual(ids(theirs.parsed));
      }
    }
  });

  it("migrates the reference cases, then converts their trees", () => {
    const inputs = fixture<{ cases: { id: string; document: Doc }[] }>("inputs/migrations.json");
    const results = fixture<{ id: string; once: Doc }[]>("results/settings/migrations.json");
    // Version 3 documents are the current format; a higher one is left untouched.
    for (const [i, { id, document }] of inputs.cases.entries()) {
      if (id === "v3-untouched") continue;
      expect(migrate(document), id).toEqual(converted(results[i]?.once ?? {}));
    }
  });

  it("stamps the reference cases", () => {
    const inputs = fixture<{ cases: { id: string; now: string; prev: Doc | null; next: Doc }[] }>(
      "inputs/stamping.json",
    );
    const results = fixture<{ id: string; stamped: Doc }[]>("results/settings/stamping.json");
    for (const [i, { id, now, prev, next }] of inputs.cases.entries()) {
      const stamped = stamp(prev ?? undefined, next, Date.parse(now), "00000000000000aa");
      expect(stamped, id).toEqual(results[i]?.stamped);
    }
  });

  it("runs the reference category cases, without null defaults", () => {
    const input = fixture<{ document: Doc; payload: Doc }>("inputs/categories.json");
    const results = Object.fromEntries(
      fixture<{ id: string; result: unknown }[]>("results/settings/categories.json").map((r) => [
        r.id,
        r.result,
      ]),
    );
    expect(pickCategories(input.document, ["shelves", "profiles"])).toEqual(
      results["pick-shelves-profiles"],
    );
    expect(mergeCategories(input.document, input.payload, ["visual_global"])).toEqual(
      results["merge-visual"],
    );
    const { screensaverIdleBackupAcSec, screensaverIdleBackupBatterySec, ...reset } = results[
      "reset-shelves-screensaver"
    ] as Doc;
    expect([screensaverIdleBackupAcSec, screensaverIdleBackupBatterySec]).toEqual([null, null]);
    expect(resetCategories(input.document, ["shelves", "screensaver"])).toEqual(reset);
    expect(detectCategories(input.payload).sort()).toEqual(results["detect-bare"]);
    expect(detectCategories({ state: input.payload }).sort()).toEqual(results["detect-wrapped"]);
  });

  it("reads the same document after the backend, for every reference document", () => {
    const documents = [
      ...settingsInputs(),
      ...earlierFiles(),
      ["representative", representative()],
    ];
    const first = documents.map(([, raw]) => parse(raw));
    const sanitized = sanitizeInBackend(first);
    const twice = sanitizeInBackend(sanitized);
    for (const [i, [name]] of documents.entries()) {
      expect(parse(sanitized[i]), String(name)).toEqual(first[i]);
      expect(twice[i], String(name)).toEqual(sanitized[i]);
    }
    expect(documents.length).toBeGreaterThan(20);
  });
});
