// The dialogs that write and read settings files: export and import of one list or of everything,
// the full export and import by category, reset by category, and export and reset.
import { ShButton, ShButtonSet, ShModal, ShTextField, ShToggleRow } from "@shelveslabs/ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  type FileHandler,
  type FileScope,
  type ImportRead,
  type PreviewItem,
  type SnapshotPreview,
  scopeCategories,
} from "../backups/files";
import { CATEGORIES } from "../settings/categories";
import { confirmAction } from "./dialogs";
import { type Screen, useScreen, useTexts } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

/** Where the panel's file dialogs start when the backend names no folder. */
export const FALLBACK_FOLDER = "~/Downloads";

const DEFAULT_NAMES: Readonly<Record<FileScope, string>> = {
  all: "deck-shelves",
  shelves: "deck-shelves-shelves",
  smart: "deck-shelves-smart-shelves",
};

const SCOPE_TEXTS: Readonly<Record<FileScope, { import: string; export: string; suffix: string }>> =
  {
    all: { import: "import_settings", export: "export_settings", suffix: "all" },
    shelves: { import: "import_shelves", export: "export_shelves", suffix: "shelves" },
    smart: { import: "import_smart_shelves", export: "export_smart_shelves", suffix: "smart" },
  };

const STATUS_TEXTS: Readonly<Record<ImportRead["kind"], string>> = {
  found: "import_status_found",
  missing: "import_status_not_found",
  invalid: "import_status_invalid",
  empty: "import_status_empty",
};

/** A file name as the exports write it: no spaces or odd characters, ending in `.json`. */
export function jsonFileName(name: string): string {
  const base =
    name
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9._-]/g, "")
      .replace(/-+/g, "-") || "deck-shelves";
  return base.toLowerCase().endsWith(".json") ? base : `${base}.json`;
}

export function splitPath(path: string): { readonly folder: string; readonly name: string } {
  const at = path.replace(/\\/g, "/").lastIndexOf("/");
  return at < 0
    ? { folder: "", name: path }
    : { folder: path.slice(0, at), name: path.slice(at + 1) };
}

export function joinPath(folder: string, name: string): string {
  if (!folder) return name;
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(separator) ? `${folder}${name}` : `${folder}${separator}${name}`;
}

/** A category's name in the lists of the export, import and reset dialogs. */
export function categoryLabel(t: Translate, category: string): string {
  return t(`settings_category_${category === "behavior" ? "behaviour" : category}`);
}

const baseName = (path: string) => splitPath(path).name;

function useBusy(): [busy: boolean, run: (work: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [
    busy,
    (work) => {
      setBusy(true);
      void work().finally(() => setBusy(false));
    },
  ];
}

function DialogButtons(p: {
  cancel: string;
  confirm: string;
  busy?: boolean;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ShButtonSet fill>
      <ShButton shape="wide" onActivate={p.onCancel}>
        {p.cancel}
      </ShButton>
      <ShButton
        shape="wide"
        variant={p.destructive ? "danger" : "primary"}
        busy={p.busy ? p.confirm : undefined}
        onActivate={p.onConfirm}
      >
        {p.confirm}
      </ShButton>
    </ShButtonSet>
  );
}

/** A browse button for a place with a file picker; without one, the path is typed. */
function Browse(p: {
  label: string;
  pick: () => Promise<string | undefined>;
  done: (path: string) => void;
  autoFocus?: boolean;
}) {
  const screen = useScreen();
  const t = useTexts();
  const [busy, run] = useBusy();
  if (!screen.facade.ports.filePicker) return null;
  return (
    <ShButton
      autoFocus={p.autoFocus}
      busy={busy ? t("loading") : undefined}
      onActivate={() =>
        run(() =>
          p.pick().then(
            (path) => {
              if (path) p.done(path);
            },
            (error) => toast(screen, "error", String(error)),
          ),
        )
      }
    >
      {p.label}
    </ShButton>
  );
}

function NameField(p: { value: string; onChange: (name: string) => void }) {
  const t = useTexts();
  const id = useId();
  return <ShTextField id={id} label={t("file_name")} value={p.value} onChange={p.onChange} />;
}

function FolderRow(p: { folder: string; onChange: (folder: string) => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  return (
    <div className="ds-folder">
      <span className="ds-folder__path">{p.folder}</span>
      <Browse
        label={t("browse")}
        pick={() =>
          facade.ports.filePicker?.pickFolder({ start: p.folder }) ?? Promise.resolve(undefined)
        }
        done={p.onChange}
      />
    </div>
  );
}

/** What the file at `path` holds for the scope, read again whenever the path changes. */
function useImportRead(path: string, scope: FileScope): ImportRead | undefined {
  const { facade } = useScreen();
  const [read, setRead] = useState<ImportRead>();
  useEffect(() => {
    let alive = true;
    setRead(undefined);
    void facade.files.readImport(path, scope).then(
      (found) => {
        if (alive) setRead(found);
      },
      () => {
        if (alive) setRead({ kind: "missing" });
      },
    );
    return () => {
      alive = false;
    };
  }, [facade, path, scope]);
  return read;
}

function FileStatus({ path, read }: { path: string; read: ImportRead | undefined }) {
  const t = useTexts();
  const wrong = read !== undefined && read.kind !== "found";
  const mark = read ? (wrong ? "✗" : "✓") : "…";
  return (
    <div className="ds-file-status">
      <div className="ds-file-status__path">{path}</div>
      <div
        className={
          wrong ? "ds-file-status__state ds-file-status__state--wrong" : "ds-file-status__state"
        }
      >
        {mark} {read ? t(STATUS_TEXTS[read.kind]) : t("loading")}
      </div>
    </div>
  );
}

/** A file to import, picked or typed, with what it holds. */
function ImportSource(p: {
  folder: string;
  name: string;
  read: ImportRead | undefined;
  onPick: (path: string) => void;
  onName: (name: string) => void;
}) {
  const { facade } = useScreen();
  const t = useTexts();
  const path = joinPath(p.folder, p.name);
  return (
    <>
      <Browse
        autoFocus
        label={t("import_choose_file")}
        pick={() =>
          facade.ports.filePicker?.pickFile({ start: path, extensions: ["json"] }) ??
          Promise.resolve(undefined)
        }
        done={p.onPick}
      />
      <NameField value={p.name} onChange={p.onName} />
      <FileStatus path={path} read={p.read} />
    </>
  );
}

function useFilePath(start: string) {
  const first = splitPath(start);
  const [folder, setFolder] = useState(first.folder);
  const [name, setName] = useState(first.name);
  return {
    folder,
    name,
    path: joinPath(folder, name),
    setName,
    setFolder,
    pick(path: string) {
      const picked = splitPath(path);
      setFolder(picked.folder);
      setName(picked.name);
    },
  };
}

async function importFrom(screen: Screen, path: string, scope: FileScope): Promise<void> {
  const { facade } = screen;
  const t = screen.texts.current();
  const read = await facade.files.readImport(path, scope);
  if (read.kind === "found") {
    const done = await facade.files.importAll(path, scopeCategories(scope));
    toast(
      screen,
      done ? "import" : "error",
      done ? `${t("toast_imported")}: ${path}` : t("toast_failed_save"),
    );
    return;
  }
  const found =
    read.kind === "missing" ? await facade.files.alternativeImport(path, scope) : undefined;
  const texts = SCOPE_TEXTS[scope];
  if (found) {
    confirmAction(screen, {
      title: t(texts.import),
      body: t(`import_offer_alternative_${texts.suffix}`, {
        missing: baseName(path),
        found: baseName(found),
      }),
      okText: t(texts.import),
      cancelText: t("cancel"),
      onConfirm: () =>
        void importFrom(screen, found, scope).catch((error) =>
          toast(screen, "error", String(error)),
        ),
    });
    return;
  }
  const key =
    read.kind === "empty"
      ? `import_error_empty_${texts.suffix}`
      : read.kind === "invalid"
        ? "import_error_invalid"
        : "import_error_not_found";
  toast(screen, "error", t(key, { path }));
}

function ImportDialog(p: { scope: FileScope; start: string; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const file = useFilePath(p.start);
  const read = useImportRead(file.path, p.scope);
  const title = t(SCOPE_TEXTS[p.scope].import);
  const go = () => {
    p.close();
    void importFrom(screen, file.path, p.scope).catch((error) =>
      toast(screen, "error", String(error)),
    );
  };
  return (
    <ShModal
      title={title}
      description={file.folder}
      onCancel={p.close}
      onConfirm={go}
      confirmHint={title}
      closeModal={p.close}
      actions={
        <DialogButtons cancel={t("cancel")} confirm={title} onCancel={p.close} onConfirm={go} />
      }
    >
      <ImportSource
        folder={file.folder}
        name={file.name}
        read={read}
        onPick={file.pick}
        onName={file.setName}
      />
    </ShModal>
  );
}

function ExportDialog(p: {
  title: string;
  name: string;
  folder: string;
  destructive?: boolean;
  /** The file's name from the typed one; `.json` added by default. */
  fileName?: (name: string) => string;
  write: (path: string) => Promise<boolean>;
  close: () => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const [name, setName] = useState(p.name);
  const [folder, setFolder] = useState(p.folder);
  const [busy, run] = useBusy();
  const save = () =>
    run(async () => {
      const done = await p.write(joinPath(folder, (p.fileName ?? jsonFileName)(name)));
      if (!done) return toast(screen, "error", t("toast_failed_export"));
      toast(screen, "export", t("toast_exported_file"));
      p.close();
    });
  return (
    <ShModal
      title={p.title}
      description={folder}
      onCancel={p.close}
      onConfirm={save}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <DialogButtons
          cancel={t("cancel")}
          confirm={busy ? t("loading") : t("save")}
          busy={busy}
          destructive={p.destructive}
          onCancel={p.close}
          onConfirm={save}
        />
      }
    >
      <NameField value={name} onChange={setName} />
      <FolderRow folder={folder} onChange={setFolder} />
    </ShModal>
  );
}

const inFolder = (screen: Screen, open: (folder: string) => void) =>
  void screen.facade.backups.defaultFolder().then((folder) => open(folder || FALLBACK_FOLDER));

/** Imports one list, or everything, from a file the dialog reads before the import. */
export function openImport(screen: Screen, scope: FileScope): void {
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <ImportDialog
        scope={scope}
        start={joinPath(folder, `${DEFAULT_NAMES[scope]}.json`)}
        close={close}
      />
    )),
  );
}

/** Exports one list, or everything, as the categories it covers. */
export function openExport(screen: Screen, scope: FileScope): void {
  const t = screen.texts.current();
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <ExportDialog
        title={t(SCOPE_TEXTS[scope].export)}
        name={DEFAULT_NAMES[scope]}
        folder={folder}
        write={(path) => screen.facade.files.exportState(path, scopeCategories(scope))}
        close={close}
      />
    )),
  );
}

/** A plugin's export or import handler, as the Backup tab lists it. */
export interface HandlerEntry extends FileHandler {
  readonly id: string;
  readonly displayName: string;
  readonly fileExtension?: string;
}

const extensionOf = (handler: HandlerEntry) => handler.fileExtension || "json";

/** Exports everything through a plugin's handler, to a file of its extension. */
export function openHandlerExport(screen: Screen, handler: HandlerEntry): void {
  const ext = extensionOf(handler);
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <ExportDialog
        title={handler.displayName}
        name="deck-shelves"
        folder={folder}
        fileName={(name) => (name.endsWith(`.${ext}`) ? name : `${name}.${ext}`)}
        write={(path) => screen.facade.files.exportThrough(handler, path)}
        close={close}
      />
    )),
  );
}

const STATE_TEXTS: Readonly<Record<PreviewItem["state"], string>> = {
  shown: "import_preview_shown",
  hidden: "import_preview_hidden",
  off: "import_preview_off",
};

function Lines({ lines }: { lines: readonly string[] }) {
  return (
    <>
      {lines.map((line, at) => (
        <span key={`${at}:${line}`} className="ds-preview-line">
          {line}
        </span>
      ))}
    </>
  );
}

function previewChoice(t: Translate, item: PreviewItem): ChoosableItem {
  const lines = [t(STATE_TEXTS[item.state])];
  if (item.sameTitle) lines.push(t("import_preview_same_title"));
  return {
    id: item.key,
    label: item.title || "—",
    hint: <Lines lines={[...lines, ...item.notes]} />,
  };
}

/** Shows what a handler's snapshot would create; only the shelves left on are imported. Without
 *  a snapshot, the failure names `source`: the file, or the handler without one. */
export function openSnapshotPreview(
  screen: Screen,
  title: string,
  found: SnapshotPreview | undefined,
  source = title,
): void {
  const t = screen.texts.current();
  if (!found) {
    toast(screen, "error", t("import_error_failed", { path: source }));
    return;
  }
  openChooseItems(screen, {
    title,
    items: found.items.map((item) => previewChoice(t, item)),
    header: found.notes.length ? <Lines lines={found.notes} /> : undefined,
    confirmLabel: t("settings_backup_import"),
    act: async (chosen, close) => {
      const done = await screen.facade.files.importPreview(found, chosen);
      toast(screen, done ? "import" : "error", t(done ? "toast_imported" : "toast_failed_save"));
      close();
    },
  });
}

function HandlerImportDialog(p: { handler: HandlerEntry; start: string; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const file = useFilePath(p.start);
  const go = () => {
    p.close();
    void screen.facade.files
      .previewFile(p.handler, file.path)
      .then((found) => openSnapshotPreview(screen, p.handler.displayName, found, file.path));
  };
  return (
    <ShModal
      title={p.handler.displayName}
      description={file.folder}
      onCancel={p.close}
      onConfirm={go}
      confirmHint={p.handler.displayName}
      closeModal={p.close}
      actions={
        <DialogButtons
          cancel={t("cancel")}
          confirm={t("settings_backup_import")}
          onCancel={p.close}
          onConfirm={go}
        />
      }
    >
      <Browse
        autoFocus
        label={t("import_choose_file")}
        pick={() =>
          screen.facade.ports.filePicker?.pickFile({
            start: file.path,
            extensions: [extensionOf(p.handler)],
          }) ?? Promise.resolve(undefined)
        }
        done={file.pick}
      />
      <NameField value={file.name} onChange={file.setName} />
    </ShModal>
  );
}

/** Imports through a plugin's handler, from `deck-shelves.<extension>` in the default folder. */
export function openHandlerImport(screen: Screen, handler: HandlerEntry): void {
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <HandlerImportDialog
        handler={handler}
        start={joinPath(folder, `deck-shelves.${extensionOf(handler)}`)}
        close={close}
      />
    )),
  );
}

/** Writes the whole document, then resets everything once the file is written. */
export function openExportAndReset(screen: Screen): void {
  const t = screen.texts.current();
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <ExportDialog
        title={t("mount_crash_export_and_reset")}
        name="deck-shelves-backup"
        folder={folder}
        destructive
        write={(path) => screen.facade.exportAndReset(path)}
        close={close}
      />
    )),
  );
}

export interface ChoosableItem {
  readonly id: string;
  readonly label: string;
  readonly hint?: ReactNode;
  readonly hidden?: boolean;
  /** Ticked when the dialog opens; true unless false. */
  readonly checked?: boolean;
}

function ChooseItemsDialog(p: {
  title: string;
  description?: string;
  items: readonly ChoosableItem[];
  confirmLabel: string;
  header?: ReactNode;
  destructive?: boolean;
  onConfirm: (chosen: readonly string[]) => Promise<unknown>;
  close: () => void;
}) {
  const t = useTexts();
  const visible = p.items.filter((item) => !item.hidden);
  const [chosen, setChosen] = useState(
    () => new Set(visible.filter((item) => item.checked !== false).map((item) => item.id)),
  );
  const [busy, run] = useBusy();
  const all = visible.length > 0 && visible.every((item) => chosen.has(item.id));
  const pick = (id: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const confirm = () => run(() => p.onConfirm(Array.from(chosen)));
  return (
    <ShModal
      title={p.title}
      description={p.description}
      onCancel={p.close}
      onConfirm={confirm}
      confirmHint={p.confirmLabel}
      closeModal={p.close}
      actions={
        <DialogButtons
          cancel={t("cancel")}
          confirm={busy ? `${p.confirmLabel}…` : p.confirmLabel}
          destructive={p.destructive}
          onCancel={p.close}
          onConfirm={confirm}
        />
      }
    >
      {p.header}
      {visible.length > 0 ? (
        <ShToggleRow
          label={<strong>{t("select_items_all")}</strong>}
          checked={all}
          line="thick"
          onChange={(on) => setChosen(new Set(on ? visible.map((item) => item.id) : []))}
        />
      ) : null}
      {visible.length === 0 ? (
        <div className="ds-note ds-note--center">—</div>
      ) : (
        visible.map((item) => (
          <ShToggleRow
            key={item.id}
            label={item.label}
            description={item.hint}
            checked={chosen.has(item.id)}
            onChange={(on) => pick(item.id, on)}
          />
        ))
      )}
    </ShModal>
  );
}

/** Asks which items to act on, all ticked at first; `act` closes the dialog when it is done. */
export function openChooseItems(
  screen: Screen,
  options: Omit<Parameters<typeof ChooseItemsDialog>[0], "close" | "onConfirm"> & {
    readonly act: (chosen: readonly string[], close: () => void) => Promise<unknown>;
  },
): void {
  const { act, ...rest } = options;
  screen.open((close) => (
    <ChooseItemsDialog {...rest} onConfirm={(chosen) => act(chosen, close)} close={close} />
  ));
}

const categoryItems = (t: Translate, hidden?: (category: string) => boolean): ChoosableItem[] =>
  CATEGORIES.map((id) => ({ id, label: categoryLabel(t, id), hidden: hidden?.(id) }));

/** The full export, of the categories the user ticks. */
export function openExportCategories(screen: Screen): void {
  inFolder(screen, (folder) =>
    screen.open((close) => <ExportCategoriesDialog folder={folder} close={close} />),
  );
}

function ExportCategoriesDialog(p: { folder: string; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const [name, setName] = useState("deck-shelves");
  const [folder, setFolder] = useState(p.folder);
  return (
    <ChooseItemsDialog
      title={t("export_settings")}
      description={t("settings_export_pick_desc")}
      items={categoryItems(t)}
      confirmLabel={t("save")}
      header={
        <>
          <NameField value={name} onChange={setName} />
          <FolderRow folder={folder} onChange={setFolder} />
        </>
      }
      onConfirm={async (chosen) => {
        const done = await screen.facade.files.exportAll(
          joinPath(folder, jsonFileName(name)),
          chosen,
        );
        toast(
          screen,
          done ? "export" : "error",
          t(done ? "toast_exported_file" : "toast_failed_export"),
        );
        if (done) p.close();
      }}
      close={p.close}
    />
  );
}

/** The full import, of the categories the file holds that the user ticks. */
export function openImportCategories(screen: Screen): void {
  inFolder(screen, (folder) =>
    screen.open((close) => (
      <ImportCategoriesDialog start={joinPath(folder, "deck-shelves.json")} close={close} />
    )),
  );
}

function ImportCategoriesDialog(p: { start: string; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const file = useFilePath(p.start);
  const read = useImportRead(file.path, "all");
  const held = read?.kind === "found" ? read.categories : [];
  // The list starts again with each file's categories, all ticked, as the export's does.
  return (
    <ChooseItemsDialog
      key={held.join()}
      title={t("import_settings")}
      items={categoryItems(t, (id) => !held.includes(id))}
      confirmLabel={t("import_settings")}
      header={
        <ImportSource
          folder={file.folder}
          name={file.name}
          read={read}
          onPick={file.pick}
          onName={file.setName}
        />
      }
      onConfirm={async (chosen) => {
        if (read?.kind !== "found") {
          const key =
            read?.kind === "empty"
              ? "import_error_empty_all"
              : read?.kind === "invalid"
                ? "import_error_invalid"
                : "import_error_not_found";
          return toast(screen, "error", t(key, { path: file.path }));
        }
        const done = await screen.facade.files.importAll(file.path, chosen);
        toast(
          screen,
          done ? "import" : "error",
          done ? `${t("toast_imported")}: ${file.path}` : t("toast_failed_save"),
        );
        if (done) p.close();
      }}
      close={p.close}
    />
  );
}

/** Resets the categories the user ticks; the Home's failure goes with any of them. */
export function openResetCategories(screen: Screen): void {
  const t = screen.texts.current();
  openChooseItems(screen, {
    title: t("reset_all_confirm_title"),
    description: t("settings_reset_pick_desc"),
    items: categoryItems(t),
    confirmLabel: t("reset_all_confirm_ok"),
    destructive: true,
    async act(chosen, close) {
      if (!(await screen.facade.resetCategories(chosen))) return;
      screen.facade.mounts.report("home", false);
      toast(screen, "reset", t("toast_settings_reset"));
      close();
    },
  });
}
