// The full backup's questions: export all data, with the private notice and every account as a
// separate choice; import a backup after its preview, replace asked a second time; and erase all
// data, asked twice.
import { BACKUP_EXTENSION, freeNames, writeFirstFree } from "../backups/free-name";
import type { BackupPreview, Exported } from "../backups/full-backup";
import { dateTimeOf, nowOf } from "./dates";
import { confirmAction } from "./dialogs";
import { pickFile } from "./file-picker";
import { backupName, inFolder } from "./files";
import { joinPath } from "./folders";
import type { Screen } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

const count = (list: unknown) => (Array.isArray(list) ? list.length : 0);

const changes = new Set<() => void>();

/** Hears each import and erase that went through, which change what the data takes. */
export function onDataChanged(listener: () => void): () => void {
  changes.add(listener);
  return () => void changes.delete(listener);
}

// Tells the listeners when the change went through; answers whether it did.
function told<T>(done: T): T {
  if (done) for (const listener of [...changes]) listener();
  return done;
}

// The path errors the data library gives on a write or a read, each with its own text.
const PATH_TEXTS: Readonly<Record<string, string>> = {
  file_exists: "backup_error_file_exists",
  file_is_link: "backup_error_file_is_link",
  not_a_file: "backup_error_not_a_file",
};

const failedText = (t: Translate, error: string | undefined, otherwise: string) =>
  t(PATH_TEXTS[error ?? ""] ?? otherwise);

function exportedToast(screen: Screen, t: Translate, done: Exported, name: string) {
  if (done.ok) toast(screen, "export", t("backup_exported", { name }));
  else toast(screen, "error", failedText(t, done.error, "backup_export_failed"));
}

/** The names the folder holds; none when it cannot be listed, so the day's name is tried. */
async function takenIn(screen: Screen, folder: string): Promise<Set<string>> {
  const listing = await screen.facade.folders.list(folder, {
    extensions: [BACKUP_EXTENSION.slice(1)],
  });
  return new Set(listing?.entries.map((entry) => entry.name));
}

/** Writes the day's file, or the first free name after it, and toasts how it went. */
async function exportFree(
  screen: Screen,
  folder: string,
  choice: { everyAccount: boolean; partial?: boolean },
): Promise<Exported> {
  const t = screen.texts.current();
  const base = backupName(nowOf(screen.facade), choice.partial);
  const names = freeNames(base, await takenIn(screen, folder));
  const account = screen.facade.accountKey();
  const written = await writeFirstFree(names, (name) =>
    screen.facade.backups.full.exportAll(joinPath(folder, name), { account, ...choice }),
  );
  const offered = !choice.partial && written.done.error === "backup_incomplete";
  if (!offered) exportedToast(screen, t, written.done, written.name);
  return written.done;
}

/** Writes the partial file, which names what it lacks, after the user agrees. */
function offerPartial(screen: Screen, folder: string, everyAccount: boolean, done: Exported) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("backup_incomplete"),
    body: t("backup_incomplete_desc", { missing: (done.missing ?? []).join(", ") }),
    okText: t("backup_save_partial"),
    cancelText: t("cancel"),
    onConfirm: () => void exportFree(screen, folder, { everyAccount, partial: true }),
  });
}

async function exportTo(screen: Screen, folder: string, everyAccount: boolean) {
  const done = await exportFree(screen, folder, { everyAccount });
  if (done.error === "backup_incomplete") offerPartial(screen, folder, everyAccount, done);
}

/** Writes `deck-shelves-<YYYY-MM-DD>.slvault` to the default folder, or the first free name after
 *  it, the signed-in account's unless the user picks every account. */
export function openExportAll(screen: Screen): void {
  const t = screen.texts.current();
  inFolder(screen, (folder) =>
    confirmAction(screen, {
      title: t("backup_export_all"),
      body: t("backup_private_notice"),
      okText: t("save"),
      cancelText: t("cancel"),
      toggleLabel: t("backup_export_all_accounts"),
      toggleDesc: t("backup_export_all_accounts_desc"),
      onConfirm: (everyAccount) => void exportTo(screen, folder, everyAccount),
    }),
  );
}

/** What the preview says the file holds, in one line per part. */
export function previewLines(screen: Screen, preview: BackupPreview): string[] {
  const t = screen.texts.current();
  const settings = preview.settings ?? {};
  const when = Date.parse(preview.createdAt);
  return [
    t("backup_import_preview", {
      when: Number.isNaN(when) ? preview.createdAt : dateTimeOf(screen.facade)(when),
      shelves: count(settings.shelves),
      smart: count(settings.smartShelves),
      profiles: count(settings.profiles),
    }),
    ...(preview.everyAccount ? [t("backup_import_every_account")] : []),
    ...(preview.missing.length
      ? [t("backup_import_partial", { missing: preview.missing.join(", ") })]
      : []),
  ];
}

function importNow(screen: Screen, path: string, mode: "merge" | "replace") {
  const t = screen.texts.current();
  void screen.facade.importBackup(path, mode).then((brought) => {
    if (told(brought)) toast(screen, "import", t("backup_imported"));
    else toast(screen, "error", t("backup_import_failed"));
  });
}

function askReplace(screen: Screen, path: string) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("backup_import_replace"),
    body: t("backup_import_replace_confirm"),
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: () => importNow(screen, path, "replace"),
  });
}

function askImport(screen: Screen, path: string, preview: BackupPreview) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("backup_import_all"),
    body: previewLines(screen, preview).join(" · "),
    okText: t("settings_backup_import"),
    cancelText: t("cancel"),
    toggleLabel: t("backup_import_replace"),
    toggleDesc: t("backup_import_replace_desc"),
    onConfirm: (replace) => (replace ? askReplace(screen, path) : importNow(screen, path, "merge")),
  });
}

/** Picks a `.slvault` file, reads it within the limits and shows what it holds before the import;
 *  merge unless the user picks replace. */
export function openImportBackup(screen: Screen): void {
  const { facade } = screen;
  const t = screen.texts.current();
  inFolder(screen, async (start) => {
    const path = await pickFile(screen, { start, extensions: ["slvault"] });
    if (!path) return;
    const preview = await facade.backups.full.inspect(path);
    if ("error" in preview)
      toast(screen, "error", failedText(t, preview.error, "backup_unreadable"));
    else askImport(screen, path, preview);
  });
}

function eraseNow(screen: Screen) {
  const t = screen.texts.current();
  void screen.facade.eraseAll().then((done) => {
    told(done);
    toast(screen, done ? "copy" : "error", t(done ? "data_erased" : "toast_failed_save"));
  });
}

/** Removes this line's data of every account on the device after two questions; exported files
 *  stay, and the first question says so. */
export function openEraseAll(screen: Screen): void {
  const t = screen.texts.current();
  const again = () =>
    confirmAction(screen, {
      title: t("data_erase_all"),
      body: t("data_erase_all_confirm_again"),
      okText: t("data_erase_all"),
      cancelText: t("cancel"),
      destructive: true,
      onConfirm: () => eraseNow(screen),
    });
  confirmAction(screen, {
    title: t("data_erase_all"),
    body: t("data_erase_all_confirm"),
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: again,
  });
}
