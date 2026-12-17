// @vitest-environment jsdom
// Sharing from the panel's menus and reading a share back through the Shelves toolbar.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { openShareDialog } from "../../src/presentation/sharing/share-dialog";
import { encodeShare } from "../../src/sharing/code";
import { SHARE_ID } from "../../src/sharing/register";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const copied: string[] = [];
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: { writeText: async (text: string) => void copied.push(text) },
});
afterEach(() => {
  copied.length = 0;
});

// Shared across accounts: a per-account document with shelves and no owner makes the start ask which
// account they belong to, and that dialog opens over the ones under test whenever its round ends.
const DOC: Doc = {
  ...BASE,
  schemaVersion: 3,
  accountSettings: { mode: "shared" },
  shelves: [
    {
      id: "installed",
      title: "Installed",
      enabled: true,
      hiddenAppIds: [101],
      source: { type: "filter", filter: { condition: { filter: "installed" } } },
    },
    {
      id: "couch",
      title: "Couch",
      enabled: true,
      source: { type: "collection", collectionId: "c9" },
    },
  ],
  savedFilters: [{ id: "f", name: "Kept", condition: { filter: "installed" } }],
};

async function withShare(fields: Doc = DOC) {
  const library = fakeLibrary(games(4), {
    collections: [{ id: "c1", name: "Faves", appIds: [101] }],
  });
  const p = await drawPanel(fields, { ports: { library } });
  const rowsOf = () =>
    Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="switch"]')).map(
      (r) => r.textContent,
    );
  const pick = async (label: string) => {
    const item = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']")).find(
      (e) => e.textContent?.trim() === label,
    );
    if (!item) throw new Error(`no entry ${label}`);
    await p.click(item);
  };
  const settle = async () => {
    await act(async () => {
      await p.env.advance(0);
    });
    await p.flush();
  };
  return { ...p, rowsOf, pick, settle };
}

// Packing and reading a code run on streams that finish outside the test's own turns, so what
// follows is waited for rather than assumed after a fixed number of them.
async function until(p: { settle: () => Promise<void> }, done: () => boolean) {
  for (let turn = 0; turn < 1_000; turn++) {
    await p.settle();
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("the screen never got there");
}

const shows = (text: string) => () => document.body.textContent?.includes(text) ?? false;
// The last dialog's text, read without failing while one dialog gives way to the next.
const inDialog = (text: string) => () =>
  Array.from(document.querySelectorAll(".ds-dialog-layer")).at(-1)?.textContent?.includes(text) ??
  false;

describe("the Share dialog", () => {
  it("opens from a shelf's menu on that shelf, with what stays out, and Cancel writes nothing", async () => {
    const p = await withShare();
    await p.click(p.button(t("actions"), p.container));
    await p.pick(t("share_action"));
    await p.settle();
    expect(p.dialog().textContent).toContain(t("share_title"));
    expect(p.rowsOf()).toEqual([
      `Installed${t("share_left_hidden")}`,
      t("share_include_game_lists"),
    ]);
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.written).toHaveLength(0);
    expect(Object.keys(p.files)).toEqual([]);
    await p.close();
  });

  it("copies two lines, the title and the code, and saves the package as a file", async () => {
    const p = await withShare();
    openShareDialog(p.screen(), [
      { kind: "shelves", id: "installed" },
      { kind: "savedFilters", id: "f" },
    ]);
    await p.settle();
    await p.click(p.button(t("share_copy_code"), p.dialog()));
    await until(p, () => copied.length > 0);
    const [lines] = copied;
    const [first, code] = String(lines).split("\n");
    expect(first).toBe(`${t("share_clipboard_title", { title: "Installed" })} +1`);
    expect(code).toMatch(/^DSS1\./);
    expect(JSON.stringify(p.toasts.at(-1))).toContain(t("share_copied"));
    await p.click(p.button(t("share_save_file"), p.dialog()));
    await until(p, () => "/home/user/Downloads/deck-shelves-share.json" in p.files);
    const saved = JSON.parse(p.files["/home/user/Downloads/deck-shelves-share.json"] ?? "{}");
    expect(saved.deckShelvesShare).toBe(1);
    expect(saved.items.savedFilters).toEqual([
      { id: "f", name: "Kept", condition: { filter: "installed" } },
    ]);
    await p.close();
  });

  it("lists every item, each switched off, when opened without a choice", async () => {
    const p = await withShare();
    openShareDialog(p.screen());
    await p.settle();
    const toggles = Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="switch"]'));
    expect(toggles.map((r) => r.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "false",
      "true",
    ]);
    await p.close();
  });
});

describe("Import shared", () => {
  const code = () =>
    encodeShare(
      JSON.stringify({
        deckShelvesShare: 1,
        schemaVersion: 3,
        pluginVersion: "3.5.0",
        items: {
          shelves: [
            { id: "x", title: "Couch", source: { type: "collection", collectionId: "c9" } },
          ],
          savedFilters: [{ id: "y", name: "Kept", condition: { filter: "installed" } }],
        },
        collections: { c9: "Sofa" },
        providers: {},
        leftOut: { x: ["hidden"] },
      }),
    );

  it("reads a pasted code, previews it by kind and adds every item after the others", async () => {
    // The welcome tour would open over the dialog on a first run.
    const p = await withShare({ ...DOC, showcaseSeen: true });
    await p.click(p.button(t(`integration_${SHARE_ID}`), p.container));
    await p.settle();
    await p.type("nothing here");
    await p.click(p.button(t("share_read"), p.dialog()));
    await until(p, shows(t("share_error_not_share")));
    expect(p.dialog().textContent).toContain(t("share_error_not_share"));
    await p.type(`Deck Shelves: Couch +1\n${await code()}`);
    await p.click(p.button(t("share_read"), p.dialog()));
    // The preview is done when its dialog lists the last section.
    await until(p, inDialog(t("saved_filters_section")));
    const preview = p.dialog().textContent ?? "";
    expect(preview).toContain(t("share_import_title"));
    expect(preview.indexOf(t("shelves_section"))).toBeLessThan(
      preview.indexOf(t("saved_filters_section")),
    );
    expect(preview).toContain(t("share_left_hidden"));
    expect(preview).toContain(t("share_needs_collection", { name: "Sofa" }));
    expect(preview).toContain(t("share_collection_choice", { name: "Sofa" }));
    expect(preview).toContain(t("import_preview_same_title"));
    await p.click(p.button(t("settings_backup_import"), p.dialog()));
    await until(p, () => JSON.stringify(p.toasts.at(-1)).includes(t("toast_imported")));
    const shelves = (p.saved().shelves ?? []) as Doc[];
    expect(shelves.map((s) => s.title)).toEqual(["Installed", "Couch", "Couch"]);
    expect(shelves[2]).toMatchObject({ enabled: false, source: { collectionId: "c9" } });
    expect(((p.saved().savedFilters ?? []) as Doc[]).map((f) => f.name)).toEqual(["Kept", "Kept"]);
    expect(JSON.stringify(p.toasts.at(-1))).toContain(t("toast_imported"));
    await p.close();
  });

  it("registers its handlers and import type through the public calls", async () => {
    const p = await withShare();
    const registry = p.start.activation?.registry;
    for (const kind of ["exportHandler", "importHandler", "importType"] as const)
      expect(registry?.find(kind, SHARE_ID)?.owner).toBe("core");
    await p.close();
  });
});
