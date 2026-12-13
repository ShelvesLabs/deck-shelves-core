// The full backup's questions: export all data, with the private notice and every account as a
// separate choice; import a backup after its preview, replace asked a second time; and erase all
// data, asked twice.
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

function exportedToast(screen: Screen, t: Translate, done: Exported, name: string) {
  if (done.ok) toast(screen, "export", t("backup_exported", { name }));
  else toast(screen, "error", t("backup_export_failed"));
}

/** Writes the partial file, which names what it lacks, after the user agrees. */
function offerPartial(screen: Screen, folder: string, everyAccount: boolean, done: Exported) {
  const t = screen.texts.current();
  const name = `${backupName(nowOf(screen.facade), true)}.slvault`;
  const account = screen.facade.accountKey();
  confirmAction(screen, {
    title: t("backup_incomplete"),
    body: t("backup_incomplete_desc", { missing: (done.missing ?? []).join(", ") }),
    okText: t("backup_save_partial"),
    cancelText: t("cancel"),
    onConfirm: () => {
      const choice = { account, everyAccount, partial: true };
      void screen.facade.backups.full
        .exportAll(joinPath(folder, name), choice)
        .then((partial) => exportedToast(screen, t, partial, name));
    },
  });
}

async function exportTo(screen: Screen, folder: string, everyAccount: boolean) {
  const t = screen.texts.current();
  const name = `${backupName(nowOf(screen.facade))}.slvault`;
  const account = screen.facade.accountKey();
  const done = await screen.facade.backups.full.exportAll(joinPath(folder, name), {
    account,
    everyAccount,
  });
  if (done.error === "backup_incomplete") offerPartial(screen, folder, everyAccount, done);
  else exportedToast(screen, t, done, name);
}

/** Writes `deck-shelves-<YYYY-MM-DD>.slvault` to the default folder, the signed-in account's
 *  unless the user picks every account. */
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
    if ("error" in preview) toast(screen, "error", t("backup_unreadable"));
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
