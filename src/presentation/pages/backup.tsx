// The Backup tab: the snapshots line, the account choice, the files of each scope, by category and
// through the plugins' handlers, and the earlier line's settings; and the snapshots section the
// Advanced tab holds.
import { ShButton, ShButtonSet, ShFocusable, ShRow, ShSection, ShToggleRow } from "@shelveslabs/ui";
import { useCallback, useEffect, useState } from "react";
import { isPerAccount } from "../../accounts/buckets";
import type { BackupEntry } from "../../backups/backups";
import { sizeText } from "../../diagnostics/caches";
import type { EarlierView } from "../../earlier-line/records";
import { recoveryWarnBytes } from "../../settings/data";
import type { SettingsDocument } from "../../settings/model";
import { openAccountChoice } from "../announcements";
import { confirmAction } from "../dialogs";
import { pickFile, pickFolder, useCanPick } from "../file-picker";
import {
  FALLBACK_FOLDER,
  type HandlerEntry,
  handlerName,
  openExport,
  openExportCategories,
  openHandlerExport,
  openHandlerImport,
  openImport,
  openImportCategories,
} from "../files";
import { joinPath } from "../folders";
import {
  BookmarkIcon,
  DownloadIcon,
  PersonIcon,
  PlusCircleIcon,
  RefreshIcon,
  RestoreIcon,
  SparkleIcon,
  StackIcon,
  TrashIcon,
  UploadIcon,
} from "../icons";
import { dateTimeOf } from "../dates";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { openSnapshotPicker, snapshotOrigin } from "../snapshots";
import { toast } from "../toast";
import { importShared } from "../sharing/import-shared";
import { openShareDialog } from "../sharing/share-dialog";
import { SHARE_ID } from "../../sharing/register";
import { DataSections, useLoaded } from "./data";
import { useRegistrationChanges } from "./integrations";
import { PageSection, useDoc } from "./page";

// The shared items' handlers open the share dialogs.
const shared = (h: HandlerEntry) => h.id === SHARE_ID;

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** How long ago a snapshot was taken, in the user's language. */
export function snapshotAge(mtime: number, now: number, language: string): string {
  const seconds = Math.max(0, now / 1000 - mtime);
  const format = new Intl.RelativeTimeFormat(language || "en", { numeric: "auto" });
  for (const [unit, size] of UNITS)
    if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
  return format.format(0, "minute");
}

function useBackupList(): [
  readonly BackupEntry[] | undefined,
  () => void,
  (l: BackupEntry[]) => void,
] {
  const { facade } = useScreen();
  const [items, setItems] = useState<readonly BackupEntry[]>();
  const load = useCallback(() => {
    void facade.backups.list().then(setItems);
  }, [facade]);
  useEffect(load, [load]);
  return [items, load, setItems];
}

function LastSnapshot({ items }: { items: readonly BackupEntry[] | undefined }) {
  const { facade } = useScreen();
  const t = useTexts();
  if (!items) return null;
  const newest = items.length ? Math.max(...items.map((b) => b.mtime)) : undefined;
  const now = facade.ports.environment?.clock.now() ?? 0;
  const language = facade.ports.environment?.locale?.current() ?? "en";
  return (
    <div className="ds-page-hint">
      {newest === undefined
        ? t("snapshot_none_yet")
        : t("snapshot_last", { when: snapshotAge(newest, now, language) })}
    </div>
  );
}

/** The earlier line's settings, read again after an import. */
function useEarlier(): [EarlierView | undefined, () => void] {
  const { facade } = useScreen();
  const [view, setView] = useState<EarlierView>();
  const load = useCallback(() => {
    void facade.earlier.read().then(setView);
  }, [facade]);
  useEffect(load, [load]);
  return [view, load];
}

// The earlier record's time, left out for a document older releases saved without one.
const saved = (t: Translate, ms: number, dateTime: (ms: number) => string) =>
  ms > 0 ? [t("earlier_import_saved", { when: dateTime(ms) })] : [];

function EarlierOrigin({ view }: { view: EarlierView | undefined }) {
  const { facade } = useScreen();
  const t = useTexts();
  const imported = view?.imported;
  if (!imported) return null;
  return (
    <div className="ds-page-hint">
      {[
        t("earlier_import_origin", { rev: imported.rev }),
        ...saved(t, imported.updatedAt, dateTimeOf(facade)),
      ].join(" · ")}
    </div>
  );
}

function importEarlier(screen: Screen, reload: () => void): void {
  void screen.facade.earlier.importAgain().then((doc) => {
    const t = screen.texts.current();
    if (doc) toast(screen, "import", t("earlier_import_toast"));
    else toast(screen, "error", t("snapshot_import_failed"));
    reload();
  });
}

function EarlierGroup({ view, reload }: { view: EarlierView | undefined; reload: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const found = view?.found;
  if (!found) return null;
  const run = () => importEarlier(screen, reload);
  return (
    <FileGroup
      title={t("earlier_import_title")}
      description={[
        ...saved(t, found.updatedAt, dateTimeOf(screen.facade)),
        t("earlier_import_counts", {
          shelves: found.shelves,
          smart: found.smartShelves,
          profiles: found.profiles,
        }),
      ].join(" · ")}
      onImport={() => ask(screen, t("earlier_import_title"), t("earlier_import_confirm"), run)}
    />
  );
}

function Accounts() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const doc = useDoc() ?? {};
  const question = useReading({
    current: () => facade.accounts.question(),
    subscribe: (listener) => facade.accounts.subscribe(() => listener()),
  });
  const per = isPerAccount(doc as SettingsDocument);
  const others = facade.accounts.otherAccounts();
  return (
    <ShSection
      variant="page"
      title={t("account_per_account_title")}
      note={t("account_per_account_desc")}
    >
      <ShToggleRow
        label={t("account_per_account_label")}
        checked={per}
        onChange={(on) => void facade.accounts.setPerAccount(on)}
      />
      {per && others > 0 ? (
        <div className="ds-page-hint">{t("account_others_count", { count: others })}</div>
      ) : null}
      {per && question ? (
        <div className="ds-page-hint">
          <span>{t("account_choice_pending")}</span>
          <ShButtonSet align="start">
            <ShButton onActivate={() => openAccountChoice(screen, question)}>
              {t("account_choice_open")}
            </ShButton>
          </ShButtonSet>
        </div>
      ) : null}
    </ShSection>
  );
}

function FileGroup(p: {
  title: string;
  description: string;
  onExport?: () => void;
  onImport?: () => void;
}) {
  const t = useTexts();
  return (
    <ShSection
      variant="page"
      title={p.title}
      note={p.description}
      headerControl={
        <ShButtonSet>
          {p.onExport ? (
            <ShButton icon={<UploadIcon size={12} />} onActivate={p.onExport}>
              {t("settings_backup_export")}
            </ShButton>
          ) : null}
          {p.onImport ? (
            <ShButton icon={<DownloadIcon size={12} />} onActivate={p.onImport}>
              {t("settings_backup_import")}
            </ShButton>
          ) : null}
        </ShButtonSet>
      }
    />
  );
}

export function BackupTab() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const [items] = useBackupList();
  const [earlier, reloadEarlier] = useEarlier();
  const [folder, setFolder] = useState(FALLBACK_FOLDER);
  useEffect(() => {
    void facade.backups.defaultFolder().then((f) => setFolder(f || FALLBACK_FOLDER));
  }, [facade]);
  useRegistrationChanges(facade);
  const handlers = (kind: "exportHandler" | "importHandler") =>
    facade.registrations.list<HandlerEntry>(kind);
  return (
    <>
      <ShSection
        variant="page"
        title={t("settings_backup_snapshots_title")}
        note={t("settings_backup_vs_snapshot")}
        headerControl={
          <ShButton icon={<RestoreIcon size={12} />} onActivate={() => openSnapshotPicker(screen)}>
            {t("snapshot_recovery_button")}
          </ShButton>
        }
      >
        <LastSnapshot items={items} />
        <EarlierOrigin view={earlier} />
      </ShSection>
      <Accounts />
      <div className="ds-page-hint">{t("settings_backup_path_hint", { path: folder })}</div>
      <FileGroup
        title={t("settings_backup_shelves_title")}
        description={t("settings_backup_shelves_desc")}
        onExport={() => openExport(screen, "shelves")}
        onImport={() => openImport(screen, "shelves")}
      />
      <FileGroup
        title={t("settings_backup_smart_title")}
        description={t("settings_backup_smart_desc")}
        onExport={() => openExport(screen, "smart")}
        onImport={() => openImport(screen, "smart")}
      />
      <FileGroup
        title={t("settings_backup_all_title")}
        description={t("settings_backup_all_desc")}
        onExport={() => openExport(screen, "all")}
        onImport={() => openImport(screen, "all")}
      />
      <FileGroup
        title={t("settings_backup_custom_title")}
        description={t("settings_backup_custom_desc")}
        onExport={() => openExportCategories(screen)}
        onImport={() => openImportCategories(screen)}
      />
      <DataSections />
      <EarlierGroup view={earlier} reload={reloadEarlier} />
      {handlers("exportHandler").map((h) => (
        <FileGroup
          key={`exp-${h.id}`}
          title={shared(h) ? t("share_title") : handlerName(t, h)}
          description={`.${h.fileExtension || "json"}`}
          onExport={() => (shared(h) ? openShareDialog(screen) : openHandlerExport(screen, h))}
        />
      ))}
      {handlers("importHandler").map((h) => (
        <FileGroup
          key={`imp-${h.id}`}
          title={shared(h) ? t("share_import_title") : handlerName(t, h)}
          description={`.${h.fileExtension || "json"}`}
          onImport={() => (shared(h) ? void importShared(screen) : openHandlerImport(screen, h))}
        />
      ))}
    </>
  );
}

// `choice` puts a switch under the text, whose value the run is handed.
function ask(
  screen: Screen,
  title: string,
  body: string,
  run: (chosen: boolean) => void,
  choice?: { toggleLabel: string; toggleDesc: string },
) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title,
    body,
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    onConfirm: run,
    ...choice,
  });
}

/** The switch that also restores the history, for a snapshot that holds one. */
const historyChoice = (t: Translate, entry: BackupEntry) =>
  entry.history
    ? { toggleLabel: t("snapshot_restore_history"), toggleDesc: t("snapshot_restore_history_desc") }
    : undefined;

const snapshotStart = async (screen: Screen) =>
  (await screen.facade.backups.defaultFolder()) || FALLBACK_FOLDER;

async function exportSnapshot(screen: Screen, name: string) {
  const t = screen.texts.current();
  const folder = await pickFolder(screen, { start: await snapshotStart(screen) });
  if (!folder) return;
  const done = await screen.facade.backups.exportSnapshot(name, joinPath(folder, name));
  toast(
    screen,
    done ? "export" : "error",
    t(done ? "snapshot_exported" : "snapshot_export_failed"),
  );
}

async function importSnapshot(
  screen: Screen,
  setBusy: (busy: boolean) => void,
  show: (list: BackupEntry[]) => void,
) {
  const t = screen.texts.current();
  const path = await pickFile(screen, { start: await snapshotStart(screen), extensions: ["json"] });
  if (!path) return;
  setBusy(true);
  const next = await screen.facade.backups.importSnapshot(path);
  setBusy(false);
  toast(screen, "copy", t(next ? "snapshot_imported" : "snapshot_import_failed"));
  if (next) show(next);
}

function SnapshotRow(p: {
  entry: BackupEntry;
  reload: () => void;
  set: (l: BackupEntry[]) => void;
}) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const canPick = useCanPick();
  const { entry } = p;
  const { shelves, smartShelves, profiles, filters } = entry.summary;
  const restore = () =>
    ask(
      screen,
      t("snapshot_restore"),
      t("snapshot_restore_confirm"),
      (history) => {
        void facade.backups.restore(entry.name, history).then((done) => {
          toast(screen, "copy", t(done ? "snapshot_restored" : "snapshot_restore_failed"));
          p.reload();
        });
      },
      historyChoice(t, entry),
    );
  const remove = () =>
    ask(screen, t("snapshot_delete"), t("snapshot_delete_confirm"), () => {
      void facade.backups.remove(entry.name).then((left) => {
        toast(screen, "copy", t(left ? "snapshot_deleted" : "snapshot_delete_failed"));
        if (left) p.set(left);
        else p.reload();
      });
    });
  return (
    <ShRow
      label={`${dateTimeOf(facade)(entry.mtime * 1000)} · ${snapshotOrigin(t, entry.name)}`}
      description={
        <span className="ds-snapshot-counts">
          <span>
            <StackIcon size={11} /> {shelves}
          </span>
          <span>
            <SparkleIcon size={11} /> {smartShelves}
          </span>
          <span>
            <PersonIcon size={11} /> {profiles}
          </span>
          <span>
            <BookmarkIcon size={11} /> {filters}
          </span>
          <span>{sizeText(entry.size)}</span>
        </span>
      }
      after={
        <ShFocusable className="ds-row-buttons" flow="horizontal">
          <ShButton
            shape="square"
            ariaLabel={t("snapshot_restore")}
            icon={<RestoreIcon size={12} />}
            onActivate={restore}
          />
          {canPick ? (
            <ShButton
              shape="square"
              ariaLabel={t("snapshot_export")}
              icon={<UploadIcon size={12} />}
              onActivate={() => void exportSnapshot(screen, entry.name)}
            />
          ) : null}
          <ShButton
            shape="square"
            ariaLabel={t("snapshot_delete")}
            icon={<TrashIcon size={12} />}
            onActivate={remove}
          />
        </ShFocusable>
      }
    />
  );
}

// A manual snapshot answers the new list, or nothing when it was not kept.
function created(
  screen: Screen,
  t: Translate,
  next: BackupEntry[] | undefined,
  show: (list: BackupEntry[]) => void,
) {
  if (next) show(next);
  toast(screen, next ? "copy" : "error", t(next ? "snapshot_created" : "toast_failed_save"));
}

/** Past the size the user set for snapshots and backups together; nothing is removed for it. */
function SizeWarning() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc() ?? {};
  const size = useLoaded(() => facade.backups.listed().then((list) => list.size)) ?? 0;
  if (size <= recoveryWarnBytes(doc)) return null;
  return <div className="ds-page-hint">{t("snapshot_size_warning", { size: sizeText(size) })}</div>;
}

function SnapshotRows(p: {
  items: readonly BackupEntry[] | undefined;
  reload: () => void;
  set: (l: BackupEntry[]) => void;
}) {
  const t = useTexts();
  if (!p.items?.length)
    return (
      <div className="ds-page-empty">{p.items ? t("snapshot_empty") : t("snapshot_loading")}</div>
    );
  return p.items.map((entry) => (
    <SnapshotRow key={entry.name} entry={entry} reload={p.reload} set={p.set} />
  ));
}

export function SnapshotsSection() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const [items, load, setItems] = useBackupList();
  const [busy, setBusy] = useState(false);
  const canPick = useCanPick();
  const list = items ?? [];
  const create = () => {
    setBusy(true);
    void facade.backups.create().then((next) => {
      setBusy(false);
      created(screen, t, next, setItems);
    });
  };
  const clearAll = () =>
    ask(screen, t("snapshot_clear_all"), t("snapshot_clear_all_confirm"), () => {
      void facade.backups.clear().then((next) => {
        setItems(next);
        toast(screen, "copy", t("snapshot_cleared_all"));
      });
    });
  return (
    <PageSection
      id="adv-snapshots"
      title={t("snapshot_title")}
      count={list.length}
      icon={<StackIcon size={14} />}
      after={
        <ShFocusable className="ds-row-buttons" flow="horizontal">
          <ShButton
            shape="square"
            ariaLabel={t("snapshot_create")}
            disabled={busy}
            icon={<PlusCircleIcon size={12} />}
            onActivate={create}
          />
          {canPick ? (
            <ShButton
              shape="square"
              ariaLabel={t("snapshot_import")}
              disabled={busy}
              icon={<DownloadIcon size={12} />}
              onActivate={() => void importSnapshot(screen, setBusy, setItems)}
            />
          ) : null}
          <ShButton
            shape="square"
            ariaLabel={t("diag_refresh")}
            icon={<RefreshIcon size={12} />}
            onActivate={load}
          />
          <ShButton
            shape="square"
            ariaLabel={t("snapshot_clear_all")}
            disabled={busy || list.length === 0}
            icon={<TrashIcon size={12} />}
            onActivate={clearAll}
          />
        </ShFocusable>
      }
    >
      <div className="ds-page-hint">{t("snapshot_desc")}</div>
      <SizeWarning />
      <LastSnapshot items={items} />
      <SnapshotRows items={items} reload={load} set={setItems} />
    </PageSection>
  );
}
