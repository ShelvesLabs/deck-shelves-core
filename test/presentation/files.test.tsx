// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import {
  openExportCategories,
  openImportCategories,
  openResetCategories,
} from "../../src/presentation/files";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const DOWNLOADS = "/home/user/Downloads";
const SHELF = {
  id: "s1",
  title: "From file",
  enabled: true,
  source: { type: "filter", filter: { condition: { filter: "installed" } } },
};
const json = (value: unknown) => JSON.stringify(value);

const buttons = (root: ParentNode) =>
  Array.from(root.querySelectorAll<HTMLElement>("button, [role='button']")).map(
    (b) => b.getAttribute("aria-label") ?? b.textContent?.trim(),
  );

/** The switch of a row in the dialog opened last, by its label. */
function switchIn(dialog: HTMLElement, label: string): HTMLElement {
  const found = Array.from(dialog.querySelectorAll<HTMLElement>('[role="switch"]')).find(
    (row) => row.querySelector(".sh-row__label")?.textContent === label,
  );
  if (!found) throw new Error(`no switch "${label}"`);
  return found;
}

describe("the import dialogs", () => {
  it("shows what the file holds, read again when the name changes", async () => {
    const p = await drawPanel(BASE, {
      files: {
        [`${DOWNLOADS}/deck-shelves-shelves.json`]: json({ state: { shelves: [SHELF] } }),
        [`${DOWNLOADS}/broken.json`]: "{",
        [`${DOWNLOADS}/none.json`]: json({ state: { shelves: [] } }),
      },
    });
    await p.openAll();
    await p.click(p.button(t("import_shelves"), p.container));
    const status = () => p.dialog().querySelector(".ds-file-status")?.textContent ?? "";
    expect(status()).toBe(`${DOWNLOADS}/deck-shelves-shelves.json✓ ${t("import_status_found")}`);
    expect(buttons(p.dialog())).not.toContain(t("import_choose_file"));
    for (const [name, key] of [
      ["broken.json", "import_status_invalid"],
      ["none.json", "import_status_empty"],
      ["gone.json", "import_status_not_found"],
    ]) {
      await p.type(name as string);
      expect(status()).toBe(`${DOWNLOADS}/${name}✗ ${t(key as string)}`);
    }
    await p.close();
  });

  it("picks the file through the place's picker, on JSON files", async () => {
    const p = await drawPanel(BASE, { picks: ["/media/card/mine.json"] });
    await p.click(p.button(t("import_settings"), p.container));
    await p.click(p.button(t("import_choose_file"), p.dialog()));
    expect(p.pickedFrom).toEqual([
      { file: { start: `${DOWNLOADS}/deck-shelves.json`, extensions: ["json"] } },
    ]);
    expect(p.dialog().textContent).toContain("/media/card");
    expect((p.dialog().querySelector("input") as HTMLInputElement).value).toBe("mine.json");
    await p.close();
  });

  it("imports the scope's categories after a snapshot, and toasts the path", async () => {
    const path = `${DOWNLOADS}/deck-shelves-shelves.json`;
    const p = await drawPanel(BASE, { files: { [path]: json({ state: { shelves: [SHELF] } }) } });
    await p.openAll();
    await p.click(p.button(t("import_shelves"), p.container));
    await p.click(p.button(t("import_shelves"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["s1"]);
    expect(p.backend.calls.some((c) => c.method === "create_safety_snapshot")).toBe(true);
    expect(p.toasts.at(-1)?.body).toBe(`${t("toast_imported")}: ${path}`);
    expect(document.querySelector(".ds-dialog-layer .ds-file-status")).toBeNull();
    await p.close();
  });

  it("asks before importing without a restore point, and imports only once the user goes on", async () => {
    const path = `${DOWNLOADS}/deck-shelves-shelves.json`;
    const p = await drawPanel(BASE, {
      files: { [path]: json({ state: { shelves: [SHELF] } }) },
      methods: {
        create_safety_snapshot: () => ({ ok: false, error: "write_failed", backups: [] }),
      },
    });
    await p.openAll();
    const importing = async () => {
      await p.click(p.button(t("import_shelves"), p.container));
      await p.click(p.button(t("import_shelves"), p.dialog()));
      await p.flush();
      expect(p.dialog().textContent).toContain(t("snapshot_safety_failed"));
    };
    await importing();
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.saved().shelves).toBeUndefined();
    await importing();
    await p.click(p.button(t("snapshot_safety_continue"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["s1"]);
    await p.close();
  });

  it("offers another known export in the folder when the file is missing", async () => {
    const p = await drawPanel(BASE, {
      files: { [`${DOWNLOADS}/deck-shelves.json`]: json({ state: { shelves: [SHELF] } }) },
    });
    await p.openAll();
    await p.click(p.button(t("import_shelves"), p.container));
    await p.click(p.button(t("import_shelves"), p.dialog()));
    expect(p.dialog().textContent).toContain(
      t("import_offer_alternative_shelves", {
        missing: "deck-shelves-shelves.json",
        found: "deck-shelves.json",
      }),
    );
    await p.click(p.button(t("import_shelves"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["s1"]);
    await p.close();
  });

  it("toasts why a file could not be imported", async () => {
    const p = await drawPanel(BASE, {
      files: { [`${DOWNLOADS}/deck-shelves-smart-shelves.json`]: json({ state: {} }) },
    });
    await p.click(p.button(t("import_settings"), p.container));
    await p.click(p.button(t("import_settings"), p.dialog()));
    expect(p.toasts.at(-1)?.body).toBe(
      t("import_error_not_found", { path: `${DOWNLOADS}/deck-shelves.json` }),
    );
    expect(p.written).toHaveLength(0);
    await p.close();
  });
});

describe("the export dialogs", () => {
  it("writes the scope's categories as state, under a name the exports take", async () => {
    const p = await drawPanel({ ...BASE, allShelvesOrder: ["installed"] });
    await p.openAll();
    await p.click(p.button(t("export_shelves"), p.container));
    expect(p.dialog().textContent).toContain(DOWNLOADS);
    await p.type("My Shelves!");
    await p.click(p.button(t("save"), p.dialog()));
    const written = JSON.parse(p.files[`${DOWNLOADS}/My-Shelves.json`] ?? "{}");
    expect(Object.keys(written.state)).toEqual(["shelves", "allShelvesOrder"]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_exported_file"));
    expect(document.querySelector(".ds-dialog-layer input")).toBeNull();
    await p.close();
  });

  it("stays open with the error when the file was not written", async () => {
    const p = await drawPanel(BASE, { failWrites: true });
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.toasts.at(-1)?.body).toBe(t("toast_failed_export"));
    expect(p.dialog().querySelector("input")).not.toBeNull();
    await p.close();
  });
});

describe("the dialogs by category", () => {
  it("exports only the ticked categories, and nothing when they hold nothing", async () => {
    const p = await drawPanel(BASE);
    const screen = p.screen();
    openExportCategories(screen);
    await p.flush();
    await p.click(switchIn(p.dialog(), t("select_items_all")));
    await p.click(switchIn(p.dialog(), t("settings_category_shelves")));
    await p.click(p.button(t("save"), p.dialog()));
    const written = JSON.parse(p.files[`${DOWNLOADS}/deck-shelves.json`] ?? "{}");
    expect([written.format, written.scope, Object.keys(written.state)]).toEqual([
      "deck-shelves-settings",
      ["shelves"],
      ["shelves", "allShelvesOrder"],
    ]);
    openExportCategories(screen);
    await p.flush();
    await p.click(switchIn(p.dialog(), t("select_items_all")));
    await p.click(switchIn(p.dialog(), t("settings_category_developer")));
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.toasts.at(-1)?.body).toBe(t("toast_failed_export"));
    await p.close();
  });

  it("lists only the categories the file holds, all ticked, and imports the chosen", async () => {
    const path = `${DOWNLOADS}/deck-shelves.json`;
    const p = await drawPanel(BASE, {
      files: {
        [path]: json({
          state: { shelves: [SHELF], hideHomeTabs: true, globalHideGameNames: true },
        }),
      },
    });
    openImportCategories(p.screen());
    await p.flush();
    const listed = Array.from(p.dialog().querySelectorAll(".sh-row__label")).map(
      (l) => l.textContent,
    );
    expect(listed).toContain(t("settings_category_shelves"));
    expect(listed).not.toContain(t("settings_category_smart"));
    const ticked = Array.from(p.dialog().querySelectorAll('[role="switch"][aria-checked="true"]'));
    expect(ticked).toHaveLength(listed.length);
    await p.click(switchIn(p.dialog(), t("select_items_all")));
    await p.click(switchIn(p.dialog(), t("settings_category_shelves")));
    await p.click(p.button(t("import_settings"), p.dialog()));
    expect((p.saved().shelves as Doc[]).map((s: Doc) => s.id)).toEqual(["s1"]);
    expect(p.saved().hideHomeTabs).not.toBe(true);
    await p.close();
  });

  it("ticks every category again when another file is read", async () => {
    const p = await drawPanel(BASE, {
      files: {
        [`${DOWNLOADS}/deck-shelves.json`]: json({ state: { shelves: [SHELF] } }),
        [`${DOWNLOADS}/other.json`]: json({ state: { shelves: [SHELF], hideHomeTabs: true } }),
      },
    });
    openImportCategories(p.screen());
    await p.flush();
    await p.click(switchIn(p.dialog(), t("select_items_all")));
    await p.type("other.json");
    const switches = Array.from(p.dialog().querySelectorAll('[role="switch"]'));
    expect(switches.length).toBeGreaterThan(2);
    expect(switches.every((s) => s.getAttribute("aria-checked") === "true")).toBe(true);
    await p.close();
  });

  it("resets the ticked categories and clears the Home's failure", async () => {
    const p = await drawPanel({ ...BASE, hideHomeTabs: true, globalHideGameNames: true });
    p.start.features?.mounts.report("home", true, "broke");
    openResetCategories(p.screen());
    await p.flush();
    await p.click(switchIn(p.dialog(), t("settings_category_behaviour")));
    await p.click(p.button(t("reset_all_confirm_ok"), p.dialog()));
    expect(p.saved().hideHomeTabs).toBe(true);
    expect(p.saved().globalHideGameNames).not.toBe(true);
    expect(p.start.features?.mounts.failed()).toBe(false);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_settings_reset"));
    await p.close();
  });
});

describe("the failure notice's files and snapshots", () => {
  const SNAPSHOTS = [
    {
      name: "settings-20261020-pre-import.json",
      mtime: 1_760_000_000,
      size: 10,
      summary: { shelves: 3, smartShelves: 1, profiles: 2, filters: 0 },
    },
    {
      name: "settings-20261019.json",
      mtime: 1_759_900_000,
      size: 10,
      summary: { shelves: 2, smartShelves: 0, profiles: 0, filters: 1 },
    },
  ];

  it("exports and resets only once the export was written", async () => {
    const failing = await drawPanel(BASE, { failWrites: true });
    failing.start.features?.mounts.report("home", true, "broke");
    await failing.flush();
    await failing.click(failing.button(t("mount_crash_export_and_reset"), failing.container));
    await failing.click(failing.button(t("save"), failing.dialog()));
    expect(failing.written).toHaveLength(0);
    expect(failing.toasts.at(-1)?.body).toBe(t("toast_failed_export"));
    await failing.close();
    const p = await drawPanel(BASE);
    p.start.features?.mounts.report("home", true, "broke");
    await p.flush();
    await p.click(p.button(t("mount_crash_export_and_reset"), p.container));
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.exported).toEqual([`${DOWNLOADS}/deck-shelves-backup.json`]);
    expect(p.saved().shelves).toEqual([]);
    expect(p.toasts.at(-1)?.body).toBe(t("toast_exported_file"));
    await p.close();
  });

  it("exports a full backup and asks before resetting without the restore point", async () => {
    const written: unknown[] = [];
    const p = await drawPanel(BASE, {
      methods: {
        data_status: () => ({ on: true, reason: "" }),
        data_protocol: () => ({ ok: true, protocol: 1, version: "0.1.0" }),
        export_full_backup: ({ dest_path }) => written.push(dest_path) > 0 && { ok: true },
        create_safety_snapshot: () => ({ ok: false, error: "write_failed" }),
      },
    });
    p.start.features?.mounts.report("home", true, "broke");
    await p.flush();
    await p.click(p.button(t("mount_crash_export_and_reset"), p.container));
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect(written).toHaveLength(1);
    expect(String(written[0])).toMatch(/\/deck-shelves-\d{4}-\d{2}-\d{2}\.slvault$/);
    expect(p.dialog().textContent).toContain(t("snapshot_safety_failed"));
    await p.click(p.button(t("snapshot_safety_continue"), p.dialog()));
    await p.flush();
    const kinds = p.backend.calls.filter((c) => c.method === "create_safety_snapshot");
    expect(kinds.map((c) => c.args.kind)).toEqual(["reset"]);
    expect(p.saved().shelves).toEqual([]);
    await p.close();
  });

  it("lists the snapshots with origin and counts, and restores one", async () => {
    const none = await drawPanel(BASE);
    none.start.features?.mounts.report("home", true, "broke");
    await none.flush();
    await none.click(none.button(t("snapshot_recovery_button"), none.container));
    expect(none.toasts.at(-1)?.body).toBe(t("snapshot_none_yet"));
    await none.close();
    const p = await drawPanel(BASE, { snapshots: SNAPSHOTS });
    p.start.features?.mounts.report("home", true, "broke");
    await p.flush();
    await p.click(p.button(t("snapshot_recovery_button"), p.container));
    const text = p.dialog().textContent ?? "";
    expect(text).toContain(t("snapshot_origin_pre_import"));
    expect(text).toContain(t("snapshot_origin_auto"));
    expect(text).toContain("3 · 1 · 2 · 0");
    await p.click(p.button(t("snapshot_recovery_restore"), p.dialog()));
    expect(p.backend.calls.some((c) => c.method === "restore_backup")).toBe(true);
    expect(p.toasts.at(-1)?.body).toBe(t("snapshot_recovery_restored"));
    await p.close();
  });

  it("restores without its restore point only once the user goes on", async () => {
    const p = await drawPanel(BASE, {
      snapshots: SNAPSHOTS,
      methods: {
        restore_backup: ({ unprotected }) =>
          unprotected ? { ok: true, state: BASE } : { ok: false, error: "no_restore_point" },
      },
    });
    p.start.features?.mounts.report("home", true, "broke");
    await p.flush();
    await p.click(p.button(t("snapshot_recovery_button"), p.container));
    await p.click(p.button(t("snapshot_recovery_restore"), p.dialog()));
    await p.flush();
    expect(p.dialog().textContent).toContain(t("snapshot_safety_failed"));
    await p.click(p.button(t("snapshot_safety_continue"), p.dialog()));
    const restores = p.backend.calls.filter((c) => c.method === "restore_backup");
    expect(restores.map((c) => c.args.unprotected)).toEqual([false, true]);
    expect(p.toasts.at(-1)?.body).toBe(t("snapshot_recovery_restored"));
    await p.close();
  });

  it("puts the history back too only for a snapshot that holds it, when asked", async () => {
    const point = {
      name: "snapshot-20261021-120000-manual-0123456789abcdef",
      mtime: 1_760_100_000,
      size: 10,
      summary: { shelves: 1, smartShelves: 0, profiles: 0, filters: 0 },
      history: true,
    };
    const plain = await drawPanel(BASE, { snapshots: SNAPSHOTS });
    plain.start.features?.mounts.report("home", true, "broke");
    await plain.flush();
    await plain.click(plain.button(t("snapshot_recovery_button"), plain.container));
    expect(plain.dialog().textContent).not.toContain(t("snapshot_restore_history"));
    await plain.close();
    const p = await drawPanel(BASE, { snapshots: [point, ...SNAPSHOTS] });
    p.start.features?.mounts.report("home", true, "broke");
    await p.flush();
    await p.click(p.button(t("snapshot_recovery_button"), p.container));
    await p.click(switchIn(p.dialog(), t("snapshot_restore_history")));
    await p.click(p.button(t("snapshot_recovery_restore"), p.dialog()));
    await p.flush();
    const [restore] = p.backend.calls.filter((c) => c.method === "restore_backup");
    expect(restore?.args).toMatchObject({ name: point.name, history: true });
    await p.close();
  });

  it("offers the snapshots on a first run that found some", async () => {
    const p = await drawPanel({ enabled: false }, { snapshots: SNAPSHOTS });
    await p.flush();
    expect(buttons(p.container)).toContain(`${t("snapshot_recovery_button")} (2)`);
    expect(p.text()).toContain(t("first_run_desc_maybe_wiped"));
    await p.close();
  });
});
