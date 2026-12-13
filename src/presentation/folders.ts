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

export interface Folders {
  /** Whether the backend lists folders, asked once. */
  offered(): Promise<boolean>;
  /** The answer already known, none before the first ask settles. */
  known(): boolean | undefined;
  /** One folder; undefined when it is missing or cannot be read. */
  list(path: string, ask?: FolderAsk): Promise<Listing | undefined>;
}

export function joinPath(folder: string, name: string): string {
  if (!folder) return name;
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(separator) ? `${folder}${name}` : `${folder}${separator}${name}`;
}

const listingOf = (answer: unknown) =>
  (answer as { ok?: unknown } | undefined)?.ok === true ? (answer as Listing) : undefined;

export function folders(backend: BackendPort | undefined): Folders {
  let offered: Promise<boolean> | undefined;
  let known: boolean | undefined;
  // Asked with no path, the method answers without listing a folder; a backend without it refuses.
  const ask = (port: BackendPort) =>
    port.call(LISTING_METHOD, {}).then(
      () => true,
      () => false,
    );
  return {
    offered() {
      offered ??= (backend ? ask(backend) : Promise.resolve(false)).then((found) => {
        known = found;
        return found;
      });
      return offered;
    },
    known: () => known,
    async list(path, asked = {}) {
      const answer = await backend
        ?.call(LISTING_METHOD, {
          path,
          folders_only: asked.foldersOnly === true,
          extensions: asked.extensions ? [...asked.extensions] : null,
        })
        .catch(() => undefined);
      return listingOf(answer);
    },
  };
}
