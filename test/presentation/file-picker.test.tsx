// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { folders } from "../../src/presentation/folders";
import { scriptedBackend } from "../support/fakes";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const DOWNLOADS = "/home/user/Downloads";
const DOCUMENTS = "/home/user/Documents";
const DISK: Record<string, [name: string, folder: boolean][]> = {
  [DOWNLOADS]: [
    ["Backups", true],
    ["Locked", true],
    ["mine.json", false],
  ],
  [`${DOWNLOADS}/Backups`]: [["old.json", false]],
  [DOCUMENTS]: [],
};

const entriesIn = (folder: string, names: [string, boolean][]) =>
  names.map(([name, isFolder]) => ({ name, path: `${folder}/${name}`, folder: isFolder }));

// The user's folders at the top; any other path the stand-in disk lacks is missing.
const listFolder = ({ path = "" }: Doc) => {
  const folder = String(path);
  if (folder === "") {
    const entries = [DOCUMENTS, DOWNLOADS].map((root) => ({
      name: root.replace(/.*\//, ""),
      path: root,
      folder: true,
    }));
    return { ok: true, path: "", parent: null, entries, truncated: false };
  }
  const names = DISK[folder];
  if (!names) return { ok: false, error: "not_found" };
  const parent = folder === DOWNLOADS || folder === DOCUMENTS ? "" : folder.replace(/\/[^/]*$/, "");
  return { ok: true, path: folder, parent, entries: entriesIn(folder, names), truncated: false };
};

async function drawn(options: PanelOptions = {}) {
  const p = await drawPanel(BASE, {
    ...options,
    methods: { list_folder: listFolder, ...options.methods },
  });
  /** A row of the picker, by its label. */
  const entry = (label: string) => {
    const found = Array.from(p.dialog().querySelectorAll(".sh-row__label")).find(
      (l) => l.textContent === label,
    );
    const row = found?.closest<HTMLElement>(".sh-row");
    if (!row) throw new Error(`no entry "${label}"`);
    return row;
  };
  const listed = () => p.backend.calls.filter((c) => c.method === "list_folder" && c.args.path);
  return { ...p, entry, listed };
}

describe("the core's file picker", () => {
  it("opens the start file's folder, focused on its first entry, and picks a file", async () => {
    const p = await drawn({ picks: ["/elsewhere/never.json"] });
    await p.click(p.button(t("import_settings"), p.container));
    await p.click(p.button(t("import_choose_file"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("file_picker_file_title"));
    expect(p.listed().at(-1)?.args).toEqual({
      path: DOWNLOADS,
      folders_only: false,
      extensions: ["json"],
    });
    expect(p.entry("Backups").contains(document.activeElement)).toBe(true);
    await p.click(p.entry("Backups"));
    expect(p.entry("old.json").contains(document.activeElement)).toBe(true);
    await p.click(p.entry("old.json"));
    expect(p.dialog().textContent).toContain(`${DOWNLOADS}/Backups`);
    expect((p.dialog().querySelector("input") as HTMLInputElement).value).toBe("old.json");
    expect(p.pickedFrom).toEqual([]);
    await p.close();
  });

  it("chooses the folder it shows, asking for folders only", async () => {
    const p = await drawn();
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("browse"), p.dialog()));
    await p.click(p.entry("Backups"));
    expect(p.listed().at(-1)?.args).toMatchObject({ folders_only: true, extensions: null });
    await p.click(p.button(t("file_picker_choose_folder"), p.dialog()));
    expect(p.dialog().querySelector(".ds-folder__path")?.textContent).toBe(`${DOWNLOADS}/Backups`);
    await p.close();
  });

  it("goes up a folder, and stays where it is when a folder cannot be read", async () => {
    const p = await drawn();
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("browse"), p.dialog()));
    await p.click(p.entry("Backups"));
    await p.click(p.entry(t("file_picker_up")));
    await p.click(p.entry("Locked"));
    expect(p.toasts.at(-1)?.body).toBe(t("file_picker_unreadable"));
    expect(p.entry("Backups")).toBeTruthy();
    expect(p.entry(t("file_picker_up"))).toBeTruthy();
    expect(p.dialog().textContent).toContain(DOWNLOADS);
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.dialog().querySelector(".ds-folder__path")?.textContent).toBe(DOWNLOADS);
    await p.close();
  });

  it("says when a folder holds nothing to choose or was cut", async () => {
    const cut = { ok: true, path: DOWNLOADS, parent: "/home/user", truncated: true };
    const p = await drawn({
      methods: {
        list_folder: ({ path }) =>
          path === "/home/user"
            ? { ...cut, path, parent: "/home", entries: [] }
            : { ...cut, entries: entriesIn(DOWNLOADS, [["Backups", true]]) },
      },
    });
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("browse"), p.dialog()));
    expect(p.dialog().textContent).toContain(t("file_picker_truncated", { count: 1 }));
    await p.click(p.entry(t("file_picker_up")));
    expect(p.dialog().textContent).toContain(t("file_picker_empty"));
    expect(p.entry(t("file_picker_up")).contains(document.activeElement)).toBe(true);
    await p.close();
  });

  it("goes up from one of the user's folders to all of them, where no folder is picked", async () => {
    const p = await drawn();
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("browse"), p.dialog()));
    await p.click(p.entry(t("file_picker_up")));
    expect(p.entry("Documents")).toBeTruthy();
    expect(() => p.entry(t("file_picker_up"))).toThrow();
    expect(() => p.button(t("file_picker_choose_folder"), p.dialog())).toThrow();
    await p.click(p.entry("Documents"));
    expect(p.dialog().textContent).toContain(t("file_picker_empty"));
    await p.click(p.button(t("file_picker_choose_folder"), p.dialog()));
    expect(p.dialog().querySelector(".ds-folder__path")?.textContent).toBe(DOCUMENTS);
    await p.close();
  });

  it("uses the place's picker when no folder lists", async () => {
    const p = await drawn({
      picks: ["/media/card/mine.json"],
      methods: { list_folder: () => ({ ok: false, error: "unreadable" }) },
    });
    await p.click(p.button(t("import_settings"), p.container));
    await p.click(p.button(t("import_choose_file"), p.dialog()));
    expect(p.pickedFrom).toHaveLength(1);
    expect((p.dialog().querySelector("input") as HTMLInputElement).value).toBe("mine.json");
    await p.close();
  });
});

describe("the folder listing", () => {
  it("is offered once the backend answers the empty ask, and only then", async () => {
    const backend = scriptedBackend({ list_folder: listFolder });
    const listing = folders(backend);
    expect(listing.known()).toBeUndefined();
    expect(await listing.offered()).toBe(true);
    await listing.offered();
    expect(backend.calls).toEqual([{ method: "list_folder", args: {} }]);
    expect(listing.known()).toBe(true);
    expect(await folders(scriptedBackend()).offered()).toBe(false);
    expect(await folders(undefined).offered()).toBe(false);
  });

  it("answers no listing for a folder the backend cannot list", async () => {
    const listing = folders(scriptedBackend({ list_folder: listFolder }));
    expect(await listing.list("/gone")).toBeUndefined();
    expect((await listing.list(DOWNLOADS))?.entries).toHaveLength(3);
    expect(await folders(scriptedBackend()).list(DOWNLOADS)).toBeUndefined();
  });
});
