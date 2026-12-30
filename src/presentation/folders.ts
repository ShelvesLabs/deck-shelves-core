// The user's folders and what is under them, listed by the backend for the core's own file picker.
import type { BackendPort } from "../ports";

export const LISTING_METHOD = "list_folder";

export interface FolderEntry {
  readonly name: string;
  readonly path: string;
  readonly folder: boolean;
}

export interface Listing {
  /** Empty at the top, where the entries are the user's folders themselves. */
  readonly path: string;
  /** None at the top; empty in one of the user's folders, for the top. */
  readonly parent: string | null;
  /** Folders first, then files, each by name. */
  readonly entries: readonly FolderEntry[];
  /** The folder held more entries than were listed. */
  readonly truncated: boolean;
}

export interface FolderAsk {
  readonly foldersOnly?: boolean;
  readonly extensions?: readonly string[];
}

/** Why a folder does not open: it is not there, or it cannot be read. */
export type Unopened = "missing" | "unreadable";

export interface Folders {
  /** Whether the backend lists folders, asked once. */
  offered(): Promise<boolean>;
  /** The answer already known, none before the first ask settles. */
  known(): boolean | undefined;
  /** One folder, or why it does not open. */
  open(path: string, ask?: FolderAsk): Promise<Listing | Unopened>;
  /** One folder; undefined when it does not open. */
  list(path: string, ask?: FolderAsk): Promise<Listing | undefined>;
}

export function joinPath(folder: string, name: string): string {
  if (!folder) return name;
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(separator) ? `${folder}${name}` : `${folder}${separator}${name}`;
}

function openedOf(answer: unknown): Listing | Unopened {
  const { ok, error } = (answer ?? {}) as { ok?: unknown; error?: unknown };
  if (ok === true) return answer as Listing;
  return error === "not_found" ? "missing" : "unreadable";
}

export function folders(backend: BackendPort | undefined): Folders {
  let offered: Promise<boolean> | undefined;
  let known: boolean | undefined;
  // Asked with no path, the method answers without listing a folder; a backend without it refuses.
  const ask = (port: BackendPort) =>
    port.call(LISTING_METHOD, {}).then(
      () => true,
      () => false,
    );
  const open = async (path: string, asked: FolderAsk = {}) => {
    const answer = await backend
      ?.call(LISTING_METHOD, {
        path,
        folders_only: asked.foldersOnly === true,
        extensions: asked.extensions ? [...asked.extensions] : null,
      })
      .catch(() => undefined);
    return openedOf(answer);
  };
  return {
    offered() {
      offered ??= (backend ? ask(backend) : Promise.resolve(false)).then((found) => {
        known = found;
        return found;
      });
      return offered;
    },
    known: () => known,
    open,
    async list(path, asked) {
      const found = await open(path, asked);
      return typeof found === "string" ? undefined : found;
    },
  };
}
