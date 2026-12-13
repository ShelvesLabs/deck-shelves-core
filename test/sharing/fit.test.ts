import { describe, expect, it } from "vitest";
import { applyBundle, chosenOf, previewOf } from "../../src/backups/files";
import { defaultSettings, migrate, type SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { fitShare } from "../../src/sharing/fit";
import type { SharePackage } from "../../src/sharing/package";
import type { Ref } from "../../src/sharing/refs";

const share = (items: SharePackage["items"], more: Partial<SharePackage> = {}): SharePackage => ({
  deckShelvesShare: 1,
  schemaVersion: 3,
  pluginVersion: "3.5.0",
  items,
  collections: {},
  providers: {},
  leftOut: {},
  ...more,
});

let draws = 0;
const here = (more: Partial<Parameters<typeof fitShare>[1]> = {}) => ({
  collections: [{ id: "mine" }],
  holds: (ref: Ref) => ref.id !== "acme.list" && ref.id !== "acme",
  online: false,
  random: () => (draws++ % 97) / 100 + 0.001,
  words: (key: string, values?: Record<string, string>) =>
    values ? `${key}(${Object.values(values).join(",")})` : key,
  ...more,
});

const shelf = (id: string, fields: Doc = {}): Doc => ({
  id,
  title: id.toUpperCase(),
  source: { type: "tab", tab: "all" },
  ...fields,
});
const stateOf = (snapshot: Doc) => snapshot.state as Record<string, Doc[]>;
const reportOf = (snapshot: Doc) => snapshot.report as Record<string, Record<string, unknown>>;

describe("fitting a share to this account", () => {
  it("reads each item as the model does, and reports the ones it cannot", () => {
    const snapshot = fitShare(share({ shelves: [shelf("a"), { title: 7 }, shelf("b")] }), here());
    expect(stateOf(snapshot).shelves?.map((s) => s.title)).toEqual(["A", "B"]);
    expect(reportOf(snapshot).file).toEqual(["share_unreadable(1)"]);
  });

  it("gives every item a new id, so the import appends each one", () => {
    const doc = {
      ...migrate(defaultSettings()),
      shelves: [shelf("a")],
    } as unknown as SettingsDocument;
    const snapshot = fitShare(
      share({ shelves: [shelf("a")], savedFilters: [{ id: "f", name: "F" }] }),
      here(),
    );
    const [copy] = stateOf(snapshot).shelves ?? [];
    expect(copy?.id).not.toBe("a");
    expect(stateOf(snapshot).savedFilters?.[0]?.id).toMatch(/^sf_/);
    const next = applyBundle(doc, snapshot, "merge");
    expect((next.shelves as Doc[]).map((s) => s.title)).toEqual(["A", "A"]);
  });

  it("keeps a collection this library lists and disables a shelf on one it lacks", () => {
    const listed = shelf("a", { source: { type: "collection", collectionId: "mine" } });
    const lacking = shelf("b", { source: { type: "collection", collectionId: "theirs" } });
    const snapshot = fitShare(
      share({ shelves: [listed, lacking] }, { collections: { mine: "Mine", theirs: "Couch" } }),
      here(),
    );
    const [a, b] = stateOf(snapshot).shelves ?? [];
    expect(a?.enabled).not.toBe(false);
    expect(b?.enabled).toBe(false);
    const report = reportOf(snapshot);
    expect(report.items?.[String(b?.id)]).toEqual(["share_needs_collection(Couch)"]);
    expect(report.collections).toEqual({ [String(b?.id)]: ["theirs"] });
    const preview = previewOf(migrate(defaultSettings()), snapshot);
    if (!preview) throw new Error("no preview");
    const key = `shelves:${String(b?.id)}`;
    const picked = chosenOf(preview, new Set([key]), { [key]: { theirs: "mine" } });
    expect((picked.state as Record<string, Doc[]>).shelves?.[0]).toMatchObject({
      enabled: true,
      source: { type: "collection", collectionId: "mine" },
    });
  });

  it("never takes a collection of the same name in place of one it lacks", () => {
    const snapshot = fitShare(
      share(
        { shelves: [shelf("a", { source: { type: "collection", collectionId: "c7" } })] },
        { collections: { c7: "Couch" } },
      ),
      here({ collections: [{ id: "c8" }] }),
    );
    const [a] = stateOf(snapshot).shelves ?? [];
    expect(a?.source).toEqual({ type: "collection", collectionId: "c7" });
    expect(reportOf(snapshot).collections).toEqual({ [String(a?.id)]: ["c7"] });
  });

  it("keeps a plugin's source it lacks as stored, named by the sender's display name", () => {
    const source = { type: "external", sourceId: "acme.list" };
    const snapshot = fitShare(
      share(
        { shelves: [shelf("a", { source }), shelf("w", { source: { type: "wishlist" } })] },
        { providers: { "acme.list": "Acme lists" } },
      ),
      here(),
    );
    const [a, w] = stateOf(snapshot).shelves ?? [];
    expect(a?.source).toEqual(source);
    expect(reportOf(snapshot).items?.[String(a?.id)]).toEqual(["share_needs_provider(Acme lists)"]);
    expect(reportOf(snapshot).items?.[String(w?.id)]).toEqual(["share_needs_online"]);
    const online = fitShare(
      share({ shelves: [shelf("w", { source: { type: "wishlist" } })] }),
      here({ online: true }),
    );
    expect(reportOf(online).items).toEqual({});
  });

  it("turns the sender's left-out list into lines", () => {
    const snapshot = fitShare(
      share({ shelves: [shelf("a")] }, { leftOut: { a: ["hidden", "game_lists"] } }),
      here(),
    );
    const [a] = stateOf(snapshot).shelves ?? [];
    expect(reportOf(snapshot).items?.[String(a?.id)]).toEqual([
      "share_left_hidden",
      "share_left_game_lists",
    ]);
  });
});
