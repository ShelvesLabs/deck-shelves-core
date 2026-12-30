// The unlimited flag and the limit beside it, on a shelf and on a smart shelf: carried by every way
// a shelf leaves the document and comes back, and through the release before the flag.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyBundle, buildBundle } from "../../src/backups/files";
import { appliedDocument, takeSnapshot } from "../../src/profiles/profiles";
import {
  mergeCategories,
  type Profile,
  parseSettings,
  pickCategories,
  type SettingsDocument,
} from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { encodeShare } from "../../src/sharing/code";
import { sharePackage } from "../../src/sharing/package";
import { readShare } from "../../src/sharing/read";
import { mergeSettings } from "../../src/sync/merge";
import { recordedFile, recordedInput } from "../support/recorded";

const NOW = Date.parse("2026-10-15T15:00:00Z");
const parse = (raw: unknown) => parseSettings(raw).document as SettingsDocument;
const document = () => parse(recordedInput<{ document: Doc }>("unlimited").document);

const flagsOf = (doc: unknown) =>
  ["shelves", "smartShelves"].map((list) =>
    (((doc as Doc)[list] ?? []) as Doc[]).map((s) => [s.id, s.limit, s.unlimited]),
  );
const KEPT = [[["wall", 12, true]], [["mix", 15, true]]];

describe("the unlimited flag", () => {
  it("goes out and back with each list's category and with an export", () => {
    for (const [category, at] of [
      ["shelves", 0],
      ["smart", 1],
    ] as const) {
      const picked = JSON.parse(JSON.stringify(pickCategories(document(), [category])));
      const back = mergeCategories(parse({}), picked, [category]);
      expect(flagsOf(back)[at]).toEqual(KEPT[at]);
    }
    const bundle = JSON.parse(JSON.stringify(buildBundle(document())));
    expect(flagsOf(applyBundle(parse({}), bundle))).toEqual(KEPT);
  });

  it("goes with a share as text", async () => {
    const { shelves, smartShelves } = document() as Doc;
    const names = { collection: () => undefined, provider: () => undefined };
    const share = sharePackage(
      { deckShelvesSnapshot: 1, state: { shelves, smartShelves }, options: { gameLists: false } },
      { schemaVersion: 3, pluginVersion: "3.5.0", names },
    );
    const read = await readShare(await encodeShare(JSON.stringify(share)), 3);
    expect(read.ok && flagsOf(read.share.items)).toEqual(KEPT);
  });

  it("goes with a profile's snapshot, and stays through the merge with an older copy", () => {
    const profile = { id: "p", name: "P", linkShelves: true };
    const kept = { ...profile, snapshot: takeSnapshot(document()) } as Profile;
    expect(flagsOf(appliedDocument(parse({}), kept))).toEqual(KEPT);
    const older = (list: unknown) =>
      (list as Doc[]).map(({ unlimited: _, ...s }) => ({ ...s, updatedAt: 1 }));
    const local = document() as Doc;
    const remote = {
      ...local,
      shelves: older(local.shelves),
      smartShelves: older(local.smartShelves),
    } as Doc;
    expect(flagsOf(mergeSettings(local, remote, { now: NOW }))).toEqual(KEPT);
    expect(flagsOf(mergeSettings(remote, local, { now: NOW }))).toEqual(KEPT);
  });

  it("comes back on from a release without it, which shows both under their limits", () => {
    const release = JSON.parse(readFileSync(recordedFile("unlimited-0.2.4"), "utf8"));
    expect(release.shown).toEqual({ wall: 12, mix: 15 });
    for (const kept of [release.saved, release.sanitized])
      expect(flagsOf(parse(kept))).toEqual(KEPT);
  });
});
