// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { pickFile } from "../../src/presentation/file-picker";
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
            ? { ...cut, path, parent: "/home", entries: [], truncated: false }
            : { ...cut, entries: entriesIn(DOWNLOADS, [["Backups", true]]) },
      },
    });
    await p.click(p.button(t("export_settings"), p.container));
    await p.click(p.button(t("browse"), p.dialog()));
    const cutNote = t("file_picker_truncated", { count: 1 });
    expect(p.dialog().textContent).toContain(cutNote);
    expect(p.dialog().textContent.split(cutNote)).toHaveLength(2);
    expect(p.dialog().querySelector(".sh-modal__desc")?.textContent).toBe(cutNote);
    await p.click(p.entry(t("file_picker_up")));
    expect(p.dialog().textContent).toContain(t("file_picker_empty"));
    expect(p.dialog().querySelector(".sh-modal__desc")).toBeNull();
    expect(p.entry(t("file_picker_up")).contains(document.activeElement)).toBe(true);
    await p.close();
  });

  const HOME = new Set(["/home/user", "~"]);
  const fromHome = (path: string) => listFolder({ path: HOME.has(path) ? "" : path });
  const refusing = (refused: Record<string, string>) => ({
    list_folder: ({ path }: Doc) => {
      const error = refused[String(path)];
      return error ? { ok: false, error } : fromHome(String(path));
    },
  });
  const linesOf = (dialog: HTMLElement) =>
    Array.from(dialog.querySelectorAll(".sh-modal__desc > div"), (line) => line.textContent);

  it("says which start folder does not open and why, until it goes to another", async () => {
    for (const [error, key] of [
      ["unreadable", "file_picker_unreadable"],
      ["not_found", "import_status_not_found"],
    ] as const) {
      const p = await drawn({ methods: refusing({ [DOWNLOADS]: error }) });
      await p.click(p.button(t("export_settings"), p.container));
      await p.click(p.button(t("browse"), p.dialog()));
      expect(linesOf(p.dialog())).toEqual([t(key), DOWNLOADS]);
      expect(p.toasts).toHaveLength(0);
      await p.click(p.entry("Documents"));
      expect(linesOf(p.dialog())).toEqual([]);
      await p.close();
    }
  });

  it("says the folder of a start file does not open, never that the file is missing", async () => {
    for (const [refused, lines] of [
      [{ [DOWNLOADS]: "unreadable" }, [t("file_picker_unreadable"), DOWNLOADS]],
      [{}, []],
    ] as const) {
      const p = await drawn({ methods: refusing(refused) });
      await p.click(p.button(t("import_settings"), p.container));
      await p.click(p.button(t("import_choose_file"), p.dialog()));
      expect(linesOf(p.dialog())).toEqual(lines);
      await p.close();
    }
  });

  it("picking a file, says a start folder cannot be read, never a start file", async () => {
    const file = `${DOWNLOADS}/mine.JSON`;
    for (const [start, error, lines] of [
      [DOWNLOADS, "unreadable", [t("file_picker_unreadable"), DOWNLOADS]],
      [file, "unreadable", []],
      [`${DOWNLOADS}/typed`, "not_found", []],
    ] as const) {
      const p = await drawn({ methods: refusing({ [start]: error }) });
      void pickFile(p.screen(), { start, extensions: ["json"] });
      await p.flush();
      expect(linesOf(p.dialog())).toEqual(lines);
      await p.close();
    }
  });

  it("says the folder of a start file is missing when neither is there", async () => {
    const p = await drawn({ methods: refusing({}) });
    const folder = `${DOWNLOADS}/Gone`;
    void pickFile(p.screen(), { start: `${folder}/mine.json`, extensions: ["json"] });
    await p.flush();
    expect(linesOf(p.dialog())).toEqual([t("import_status_not_found"), folder]);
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
    expect(await listing.open("/gone")).toBe("missing");
    expect(await folders(scriptedBackend()).open(DOWNLOADS)).toBe("unreadable");
    expect((await listing.list(DOWNLOADS))?.entries).toHaveLength(3);
    expect(await folders(scriptedBackend()).list(DOWNLOADS)).toBeUndefined();
  });
});
