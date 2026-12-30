// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import type { Doc } from "../../src/settings/values";
import type { BackendHandler } from "../support/fakes";
import { drawPanel } from "../support/screens";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const DOWNLOADS = "/home/user/Downloads";
const OWNED: Doc = { enabled: true, schemaVersion: 3, accountSettings: { mode: "shared" } };
const DATA_ON = {
  data_status: () => ({ on: true, reason: "" }),
  data_protocol: () => ({ ok: true, protocol: 1, version: "0.1.0" }),
};

const named = (root: ParentNode, label: string) =>
  Array.from(root.querySelectorAll<HTMLElement>("button, [role='button']")).find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent?.trim()) === label,
  );

const sectionOf = (page: ParentNode, title: string) =>
  Array.from(page.querySelectorAll<HTMLElement>(".sh-section")).find(
    (s) => s.querySelector(".sh-section__title")?.textContent === title,
  );

const day = (path: unknown) => /deck-shelves-(\d{4}-\d{2}-\d{2})/.exec(String(path))?.[1] ?? "";

/** A folder listing that answers these names, or fails. */
const listing =
  (names: () => readonly string[] | undefined): BackendHandler =>
  () => {
    const found = names();
    if (!found) return { ok: false, error: "unreadable" };
    const entries = found.map((name) => ({ name, path: `${DOWNLOADS}/${name}`, folder: false }));
    return { ok: true, path: DOWNLOADS, parent: "", entries, truncated: false };
  };

async function backupPage(methods: Record<string, BackendHandler>, picks?: string[]) {
  const p = await drawPanel(OWNED, {
    pages: true,
    hostPage: true,
    picks,
    methods: { ...DATA_ON, ...methods },
  });
  await p.drawPage("/deck-shelves/settings");
  const press = async (label: string, root: ParentNode | undefined = document.body) => {
    const found = root && named(root, label);
    if (!found) throw new Error(`nothing to press: ${label}`);
    await p.click(found);
    await p.flush();
  };
  await press(t("settings_card_backup_title"), p.page);
  return {
    ...p,
    press,
    exportAll: async () => {
      await press(t("settings_backup_export"), sectionOf(p.page, t("backup_export_all")));
      await press(t("save"), p.dialog());
    },
    importBackup: () => press(t("backup_import_all"), p.page),
  };
}

describe("the full backup's file name", () => {
  it("takes the first name the folder does not hold, the partial file too", async () => {
    const held: string[] = [];
    const written: string[] = [];
    const p = await backupPage({
      list_folder: listing(() => held),
      export_full_backup: (args) => {
        const name = String(args.dest_path).split("/").at(-1) ?? "";
        written.push(name);
        if (!args.partial && written.length === 3) return { ok: false, error: "backup_incomplete" };
        held.push(name);
        return { ok: true };
      },
    });
    await p.exportAll();
    await p.exportAll();
    await p.exportAll();
    await p.press(t("backup_save_partial"), p.dialog());
    const date = day(written[0]);
    expect(written).toEqual([
      `deck-shelves-${date}.slvault`,
      `deck-shelves-${date}-2.slvault`,
      `deck-shelves-${date}-3.slvault`,
      `deck-shelves-${date}-partial.slvault`,
    ]);
    expect(p.toasts.at(-1)?.body).toBe(
      t("backup_exported", { name: `deck-shelves-${date}-partial.slvault` }),
    );
    await p.close();
  });

  it("names the partial file after the ones the folder holds", async () => {
    const written: string[] = [];
    let date = "";
    const p = await backupPage({
      list_folder: listing(() => (date ? [`deck-shelves-${date}-partial.slvault`] : undefined)),
      export_full_backup: (args) => {
        written.push(String(args.dest_path));
        date = day(args.dest_path);
        return args.partial ? { ok: true } : { ok: false, error: "backup_incomplete" };
      },
    });
    await p.exportAll();
    await p.press(t("backup_save_partial"), p.dialog());
    expect(written.at(-1)).toBe(`${DOWNLOADS}/deck-shelves-${date}-partial-2.slvault`);
    await p.close();
  });

  it("takes the next name while the backend says one is taken, five at most", async () => {
    let refused = 2;
    const written: string[] = [];
    const p = await backupPage({
      export_full_backup: ({ dest_path }) => {
        written.push(String(dest_path));
        return written.length > refused ? { ok: true } : { ok: false, error: "file_exists" };
      },
    });
    await p.exportAll();
    const date = day(written[0]);
    expect(written.map((w) => w.slice(DOWNLOADS.length + 1))).toEqual([
      `deck-shelves-${date}.slvault`,
      `deck-shelves-${date}-2.slvault`,
      `deck-shelves-${date}-3.slvault`,
    ]);
    refused = Number.POSITIVE_INFINITY;
    written.length = 0;
    await p.exportAll();
    expect(written).toHaveLength(5);
    expect(p.toasts.at(-1)?.body).toBe(t("backup_error_file_exists"));
    await p.close();
  });

  it("writes the day's name each time when the folder does not list", async () => {
    const written: string[] = [];
    const p = await backupPage({
      list_folder: listing(() => undefined),
      export_full_backup: ({ dest_path }) => written.push(String(dest_path)) > 0 && { ok: true },
    });
    await p.exportAll();
    await p.exportAll();
    expect(written).toHaveLength(2);
    expect(written[1]).toBe(written[0]);
    expect(written[0]).toMatch(/\/deck-shelves-\d{4}-\d{2}-\d{2}\.slvault$/);
    await p.close();
  });
});

describe("a path the data library refuses", () => {
  const REFUSALS = [
    ["file_is_link", "backup_error_file_is_link"],
    ["not_a_file", "backup_error_not_a_file"],
    ["invalid_path", "backup_export_failed"],
  ] as const;

  it("says why on the export", async () => {
    for (const [error, text] of REFUSALS) {
      const p = await backupPage({ export_full_backup: () => ({ ok: false, error }) });
      await p.exportAll();
      expect(p.toasts.at(-1)?.body).toBe(t(text));
      await p.close();
    }
  });

  it("says why on the read of a backup", async () => {
    const file = `${DOWNLOADS}/deck-shelves-2026-12-11.slvault`;
    const read = {
      file_is_link: "backup_error_file_is_link",
      not_a_file: "backup_error_not_a_file",
    };
    for (const [error, text] of [...Object.entries(read), ["corrupt", "backup_unreadable"]]) {
      const p = await backupPage({ inspect_full_backup: () => ({ ok: false, error }) }, [file]);
      await p.importBackup();
      expect(p.toasts.at(-1)?.body).toBe(t(text as string));
      await p.close();
    }
  });
});
