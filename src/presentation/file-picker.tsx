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
import type { FolderAsk, Listing } from "./folders";
import { type Screen, useScreen, useTexts } from "./screen";
import type { Translate } from "./texts";
import { toast } from "./toast";

type FileOptions = NonNullable<Parameters<FilePickerPort["pickFile"]>[0]>;
type FolderOptions = NonNullable<Parameters<FilePickerPort["pickFolder"]>[0]>;

// The ui ships no texts of its own, so every one comes from the screens' catalog.
function pickerTexts(t: Translate, count: number, folder: boolean): ShFilePickerTexts {
  return {
    places: t(folder ? "file_picker_folder_title" : "file_picker_file_title"),
    up: t("file_picker_up"),
    loading: t("loading"),
    empty: t("file_picker_empty"),
    failed: t("file_picker_unreadable"),
    truncated: t("file_picker_truncated", { count: String(count) }),
    choose: t("file_picker_choose_folder"),
    cancel: t("cancel"),
  };
}

function PickerDialog(p: {
  first: Listing;
  ask: FolderAsk;
  done: (path: string | undefined) => void;
  close: () => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const folder = p.ask.foldersOnly === true;
  const read = (path: string) => screen.facade.folders.list(path, p.ask);
  const failed = () => toast(screen, "error", t("file_picker_unreadable"));
  const listing = useShFolderListing(p.first.path, read, failed);
  const finish = (path: string | undefined) => {
    p.done(path);
    p.close();
  };
  return (
    <ShModal
      title={t(folder ? "file_picker_folder_title" : "file_picker_file_title")}
      size="wide"
      onCancel={() => p.done(undefined)}
      closeModal={p.close}
    >
      <ShFilePicker
        mode={folder ? "folder" : "open"}
        {...listing}
        onChoose={finish}
        onCancel={() => finish(undefined)}
        texts={pickerTexts(t, listing.entries.length, folder)}
      />
    </ShModal>
  );
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "");

// A start that names a file, or a folder gone since, opens the nearest folder that lists.
async function firstListing(screen: Screen, start: string | undefined, ask: FolderAsk) {
  const tries = start ? [start, folderOf(start), "~"] : ["~"];
  for (const path of tries.filter(Boolean)) {
    const found = await screen.facade.folders.list(path, ask);
    if (found) return found;
  }
  return undefined;
}

function openPicker(screen: Screen, first: Listing, ask: FolderAsk): Promise<string | undefined> {
  return new Promise((resolve) => {
    screen.open((close) => <PickerDialog first={first} ask={ask} done={resolve} close={close} />);
  });
}

async function pickThrough(
  screen: Screen,
  start: string | undefined,
  ask: FolderAsk,
  fallback: (port: FilePickerPort) => Promise<string | undefined>,
): Promise<string | undefined> {
  const first = (await screen.facade.folders.offered())
    ? await firstListing(screen, start, ask)
    : undefined;
  if (first) return openPicker(screen, first, ask);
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
