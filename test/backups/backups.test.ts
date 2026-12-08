import { describe, expect, it } from "vitest";
import { backups, snapshotKind } from "../../src/backups/backups";
import { applyBundle, buildBundle, scopeCategories, settingsFiles } from "../../src/backups/files";
import type { SettingsDocument } from "../../src/settings/model";
import { manualEnvironment, scriptedBackend } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const entry = {
  name: "settings-20261101-100000-manual.json",
  mtime: 1,
  size: 2,
  summary: { shelves: 0, smartShelves: 0, profiles: 0, filters: 0 },
};

function harness(fixtureBuild = false) {
  const backend = scriptedBackend({
    list_backups: () => ({ backups: [entry], quarantined: 2 }),
    create_backup: () => ({ ok: true, backups: [entry, entry] }),
    create_safety_snapshot: () => ({ ok: true }),
    restore_backup: ({ name }) =>
      name === "bad"
        ? { ok: false, error: "invalid_name" }
        : { ok: true, state: { enabled: true, globalLogoSize: 150 } },
    delete_backup: () => ({ ok: true, backups: [] }),
    clear_backups: () => ({ ok: true, removed: 3, backups: [] }),
    import_backup: () => ({ ok: true, backups: [entry] }),
  });
  const shown: SettingsDocument[] = [];
  const b = backups({
    backend,
    environment: manualEnvironment(),
    show: (d) => shown.push(d),
    fixtureBuild,
  });
  return { b, backend, shown };
}

describe("backups", () => {
  it("lists the snapshots and the quarantined count", async () => {
    const { b } = harness();
    expect(await b.list()).toEqual([entry]);
    expect(await b.quarantined()).toBe(2);
    expect(await b.create()).toHaveLength(2);
  });

  it("shows a restored document at once and nothing for a refused one", async () => {
    const { b, shown } = harness();
    expect(await b.restore("bad")).toBeUndefined();
    const restored = await b.restore("settings-20261101-100000.json");
    expect(restored?.globalLogoSize).toBe(150);
    expect(shown).toHaveLength(1);
  });

  it("writes no backend file in a fixture build and still lists", async () => {
    const { b, backend } = harness(true);
    await b.create();
    await b.safety("profile");
    await b.restore("settings-20261101-100000.json");
    await b.remove("x");
    await b.clear();
    await b.importSnapshot("/a.json");
    expect(backend.calls.map((c) => c.method)).toEqual(["list_backups", "list_backups"]);
  });

  it("tells the kind of a snapshot by its name", () => {
    expect(snapshotKind("settings-20261101-100000-pre-profile.json")).toBe("pre-profile");
    expect(snapshotKind("settings-20261101-100000-pre-restore.json")).toBe("pre-restore");
    expect(snapshotKind("settings-20261101-100000-import-001.json")).toBe("import");
    expect(snapshotKind("settings-20261101-100000.json")).toBeUndefined();
  });
});

describe("settings files", () => {
  const doc: Doc = {
    shelves: [{ id: "a", title: "A" }],
    smartShelves: [],
    savedFilters: [{ name: "F" }],
    smartShelvesEnabled: true,
    globalLogoSize: 120,
  };

  it("merges a bundle by id, then name, then content, and replaces per concept", () => {
    const raw = {
      state: {
        shelves: [{ id: "a", title: "Again" }, { id: "b" }],
        savedFilters: [{ name: "F" }, { name: "G" }, 3],
      },
    };
    const merged = applyBundle(doc, raw);
    expect(merged.shelves).toEqual([{ id: "a", title: "A" }, { id: "b" }]);
    expect(merged.savedFilters).toEqual([{ name: "F" }, { name: "G" }, 3]);
    expect(applyBundle(doc, raw, "replace").shelves).toEqual(raw.state.shelves);
    expect(buildBundle(doc, ["shelves"])).toEqual({
      deckShelvesSnapshot: 1,
      state: { shelves: doc.shelves },
    });
  });

  it("takes the import snapshot before every import save", async () => {
    const written = new Map<string, string>();
    const order: string[] = [];
    let live: SettingsDocument = doc;
    const files = settingsFiles({
      current: () => live,
      save: async (next) => {
        order.push("save");
        live = next;
        return true;
      },
      snapshot: async () => {
        order.push("snapshot");
      },
      writeJson: async (path, content) => {
        written.set(path, content);
        return true;
      },
      readJson: async (path) => written.get(path),
      now: () => 0,
      pluginVersion: "3.5.0",
    });
    await files.exportSmartShelves("/smart.json");
    expect(JSON.parse(written.get("/smart.json") ?? "")).toEqual({
      state: {
        smartShelves: [],
        smartShelvesEnabled: true,
        smartShelvesAtBottom: false,
        smartSurpriseMe: false,
        smartSurpriseMeCount: 0,
      },
    });
    await files.exportAll("/all.json", ["shelves"]);
    expect(JSON.parse(written.get("/all.json") ?? "")).toMatchObject({
      format: "deck-shelves-settings",
      formatVersion: 1,
      appVersion: "3.5.0",
      scope: ["shelves"],
      state: { shelves: doc.shelves },
    });
    written.set("/shelves.json", JSON.stringify({ shelves: [{ id: "z" }] }));
    expect(await files.importShelves("/shelves.json")).toBe(true);
    expect((live as Doc).shelves).toEqual([{ id: "z" }]);
    expect(await files.importShelves("/missing.json")).toBe(false);
    expect(order).toEqual(["snapshot", "save"]);
  });

  function onDisk(entries: Record<string, string>) {
    const disk = new Map(Object.entries(entries));
    return {
      disk,
      files: settingsFiles({
        current: () => ({ ...doc, allShelvesOrder: ["a"], hideHomeTabs: true }) as SettingsDocument,
        save: async () => true,
        snapshot: async () => {},
        writeJson: async (path, content) => {
          disk.set(path, content);
          return true;
        },
        readJson: async (path) => disk.get(path),
        now: () => 0,
      }),
    };
  }

  it("tells what a file holds for each scope, with its categories", async () => {
    const { files } = onDisk({
      "/d/full.json": JSON.stringify({ state: { shelves: [{ id: "a" }], hideHomeTabs: true } }),
      "/d/smart.json": JSON.stringify({ smartShelves: [] }),
      "/d/list.json": "[1]",
      "/d/bad.json": "{",
      "/d/blank.json": "",
    });
    expect(await files.readImport("/d/full.json", "shelves")).toEqual({
      kind: "found",
      categories: ["shelves", "behavior"],
    });
    expect((await files.readImport("/d/smart.json", "smart")).kind).toBe("empty");
    expect((await files.readImport("/d/smart.json", "all")).kind).toBe("found");
    expect((await files.readImport("/d/list.json", "all")).kind).toBe("invalid");
    expect((await files.readImport("/d/bad.json", "all")).kind).toBe("invalid");
    expect((await files.readImport("/d/blank.json", "all")).kind).toBe("missing");
    expect((await files.readImport("/d/gone.json", "all")).kind).toBe("missing");
  });

  it("finds another known export in the folder of a missing file", async () => {
    const { files } = onDisk({
      "/d/deck-shelves.json": JSON.stringify({ state: { smartShelves: [] } }),
      "/d/deck-shelves-smart-shelves.json": JSON.stringify({ smartShelves: [{ id: "s" }] }),
    });
    expect(await files.alternativeImport("/d/deck-shelves-shelves.json", "smart")).toBe(
      "/d/deck-shelves-smart-shelves.json",
    );
    expect(
      await files.alternativeImport("/d/deck-shelves-shelves.json", "shelves"),
    ).toBeUndefined();
  });

  it("writes a scope's categories as state, and no full export of nothing", async () => {
    const { files, disk } = onDisk({});
    expect(await files.exportState("/d/s.json", scopeCategories("shelves"))).toBe(true);
    expect(JSON.parse(disk.get("/d/s.json") ?? "")).toEqual({
      state: { shelves: doc.shelves, allShelvesOrder: ["a"] },
    });
    expect(await files.exportAll("/d/none.json", ["developer"])).toBe(false);
    expect(disk.has("/d/none.json")).toBe(false);
  });
});
