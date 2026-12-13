// The core's own file picker, over the backend's folder listing; the place's picker where the
// backend lists no folders.
import { ShButton, ShButtonSet, ShModal, ShRow } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { FilePickerPort } from "../ports";
import type { FolderAsk, FolderEntry, Listing } from "./folders";
import { ChevronRightIcon } from "./icons";
import { type Screen, useScreen, useTexts } from "./screen";
import { toast } from "./toast";

type FileOptions = NonNullable<Parameters<FilePickerPort["pickFile"]>[0]>;
type FolderOptions = NonNullable<Parameters<FilePickerPort["pickFolder"]>[0]>;

function EntryRow(p: {
  entry: FolderEntry;
  first: boolean;
  open: (path: string) => void;
  pick: (path: string) => void;
}) {
  const { entry } = p;
  const { path } = entry;
  return (
    <ShRow
      label={entry.name}
      autoFocus={p.first}
      control={entry.folder ? <ChevronRightIcon size={14} /> : undefined}
      onActivate={() => (entry.folder ? p.open(path) : p.pick(path))}
    />
  );
}

function Entries(p: {
  listing: Listing;
  open: (path: string) => void;
  pick: (path: string) => void;
}) {
  const t = useTexts();
  const { listing } = p;
  const parent = listing.parent;
  return (
    <>
      {parent === null ? null : (
        <ShRow
          key={`${listing.path}:up`}
          label={t("file_picker_up")}
          autoFocus={listing.entries.length === 0}
          onActivate={() => p.open(parent)}
        />
      )}
      {listing.entries.map((entry, at) => (
        <EntryRow key={entry.path} entry={entry} first={at === 0} open={p.open} pick={p.pick} />
      ))}
    </>
  );
}

function Notes({ listing }: { listing: Listing }) {
  const t = useTexts();
  if (listing.entries.length === 0) return <div className="ds-note">{t("file_picker_empty")}</div>;
  if (!listing.truncated) return null;
  return (
    <div className="ds-note">
      {t("file_picker_truncated", { count: String(listing.entries.length) })}
    </div>
  );
}

function PickerDialog(p: {
  first: Listing;
  ask: FolderAsk;
  done: (path: string | undefined) => void;
  close: () => void;
}) {
  const screen = useScreen();
  const t = useTexts();
  const [listing, setListing] = useState(p.first);
  const folder = p.ask.foldersOnly === true;
  const open = (path: string) =>
    void screen.facade.folders.list(path, p.ask).then((next) => {
      if (next) setListing(next);
      else toast(screen, "error", t("file_picker_unreadable"));
    });
  const pick = (path: string) => {
    p.done(path);
    p.close();
  };
  const cancel = () => {
    p.done(undefined);
    p.close();
  };
  // The top holds the user's folders and is no folder to pick.
  const choose = folder && listing.path ? () => pick(listing.path) : undefined;
  return (
    <ShModal
      title={t(folder ? "file_picker_folder_title" : "file_picker_file_title")}
      description={listing.path}
      size="wide"
      onCancel={() => p.done(undefined)}
      onConfirm={choose}
      confirmHint={t("file_picker_choose_folder")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={cancel}>
            {t("cancel")}
          </ShButton>
          {choose ? (
            <ShButton shape="wide" variant="primary" onActivate={choose}>
              {t("file_picker_choose_folder")}
            </ShButton>
          ) : null}
        </ShButtonSet>
      }
    >
      <Entries listing={listing} open={open} pick={pick} />
      <Notes listing={listing} />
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
