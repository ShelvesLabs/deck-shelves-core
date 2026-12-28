// The file picker over the backend's folder listing; the place's picker where the backend lists
// no folders.
import { ShModal } from "@shelveslabs/ui";
import {
  ShFilePicker,
  type ShFilePickerTexts,
  useShFolderListing,
} from "@shelveslabs/ui/file-picker";
import { useEffect, useState } from "react";
import type { FilePickerPort } from "../ports";
import type { FolderAsk, Listing, Unopened } from "./folders";
import { type Screen, useScreen, useTexts } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

type FileOptions = NonNullable<Parameters<FilePickerPort["pickFile"]>[0]>;
type FolderOptions = NonNullable<Parameters<FilePickerPort["pickFolder"]>[0]>;

// The ui ships no texts of its own, so every one comes from the screens' catalog.
function pickerTexts(t: Translate, folder: boolean): ShFilePickerTexts {
  return {
    places: t(folder ? "file_picker_folder_title" : "file_picker_file_title"),
    up: t("file_picker_up"),
    loading: t("loading"),
    empty: t("file_picker_empty"),
    failed: t("file_picker_unreadable"),
    choose: t("file_picker_choose_folder"),
    cancel: t("cancel"),
  };
}

/** A folder that did not open, and why. */
interface Failure {
  readonly path: string;
  readonly why: Unopened;
}

/** The first folder that opens, with the one before it that did not. */
interface Start {
  readonly first: Listing;
  readonly failure?: Failure;
}

const WHY: Readonly<Record<Unopened, string>> = {
  missing: "import_status_not_found",
  unreadable: "file_picker_unreadable",
};

const failureLines = (t: Translate, failure: Failure | undefined) =>
  failure ? [t(WHY[failure.why]), failure.path] : [];

const cutLines = (t: Translate, { truncated, entries }: Pick<Listing, "truncated" | "entries">) =>
  truncated ? [t("file_picker_truncated", { count: String(entries.length) })] : [];

/** Said under the title, which stays in place while the entries scroll. */
const said = (lines: readonly string[]) =>
  lines.length > 0 ? lines.map((line) => <div key={line}>{line}</div>) : undefined;

function PickerDialog(p: {
  start: Start;
  ask: FolderAsk;
  done: (path: string | undefined) => void;
  close: () => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const folder = p.ask.foldersOnly === true;
  const read = (path: string) => screen.facade.folders.list(path, p.ask);
  const failed = () => toast(screen, "error", t("file_picker_unreadable"));
  const { first, failure } = p.start;
  const listing = useShFolderListing(first.path, read, failed);
  const atStart = listing.path === first.path;
  const finish = (path: string | undefined) => {
    p.done(path);
    p.close();
  };
  return (
    <ShModal
      title={t(folder ? "file_picker_folder_title" : "file_picker_file_title")}
      description={said([
        ...failureLines(t, atStart ? failure : undefined),
        ...cutLines(t, listing),
      ])}
      size="wide"
      onCancel={() => p.done(undefined)}
      closeModal={p.close}
    >
      <ShFilePicker
        mode={folder ? "folder" : "open"}
        {...listing}
        onChoose={finish}
        onCancel={() => finish(undefined)}
        texts={pickerTexts(t, folder)}
      />
    </ShModal>
  );
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "");

const namesFile = (path: string, { extensions = [] }: FolderAsk) =>
  extensions.some((extension) => path.toLowerCase().endsWith(`.${extension}`));

const mayBeFile = ({ path, why }: Failure, ask: FolderAsk) =>
  !ask.foldersOnly && (why === "missing" || namesFile(path, ask));

// A start that may name a file fails as a folder, and its own folder then opens as it should.
function failureOf(failures: readonly Failure[], ask: FolderAsk): Failure | undefined {
  const last = failures.at(-1);
  return last && failures.length === 1 && mayBeFile(last, ask) ? undefined : last;
}

// A start that names a file, or a folder that does not open, opens the nearest folder that does.
async function startOf(
  screen: Screen,
  start: string | undefined,
  ask: FolderAsk,
): Promise<Start | undefined> {
  const tries = start ? [start, folderOf(start), "~"] : ["~"];
  const failures: Failure[] = [];
  for (const path of tries.filter(Boolean)) {
    const first = await screen.facade.folders.open(path, ask);
    if (typeof first !== "string") return { first, failure: failureOf(failures, ask) };
    failures.push({ path, why: first });
  }
  return undefined;
}

function openPicker(screen: Screen, start: Start, ask: FolderAsk): Promise<string | undefined> {
  return new Promise((resolve) => {
    screen.open((close) => <PickerDialog start={start} ask={ask} done={resolve} close={close} />);
  });
}

async function pickThrough(
  screen: Screen,
  start: string | undefined,
  ask: FolderAsk,
  fallback: (port: FilePickerPort) => Promise<string | undefined>,
): Promise<string | undefined> {
  const opened = (await screen.facade.folders.offered())
    ? await startOf(screen, start, ask)
    : undefined;
  if (opened) return openPicker(screen, opened, ask);
  const port = screen.facade.ports.filePicker;
  return port ? fallback(port) : undefined;
}

/** A file the user picks, from `start` and among `extensions` when given; undefined when they
 *  cancel or there is no way to pick. */
export function pickFile(screen: Screen, options: FileOptions = {}): Promise<string | undefined> {
  const ask = options.extensions ? { extensions: options.extensions } : {};
  return pickThrough(screen, options.start, ask, (port) => port.pickFile(options));
}

export function pickFolder(
  screen: Screen,
  options: FolderOptions = {},
): Promise<string | undefined> {
  return pickThrough(screen, options.start, { foldersOnly: true }, (port) =>
    port.pickFolder(options),
  );
}

/** Whether there is a way to pick a file: the backend's listing, else the place's picker. */
export function useCanPick(): boolean {
  const { facade } = useScreen();
  const [listed, setListed] = useState(() => facade.folders.known() === true);
  useEffect(() => {
    let alive = true;
    void facade.folders.offered().then((found) => {
      if (alive) setListed(found);
    });
    return () => {
      alive = false;
    };
  }, [facade]);
  return listed || facade.ports.filePicker !== undefined;
}
