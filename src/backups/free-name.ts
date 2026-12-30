// The full backup's file name: the day's, or the first one after it that the folder does not hold,
// so an export never asks the backend to write over a file.
import type { Exported } from "./full-backup";

export const BACKUP_EXTENSION = ".slvault";

/** How many names an export tries while the backend says each is taken. */
export const NAME_TRIES = 5;

const numbered = (base: string, n: number) =>
  n === 1 ? `${base}${BACKUP_EXTENSION}` : `${base}-${n}${BACKUP_EXTENSION}`;

/** `<base>.slvault`, then `<base>-2.slvault`, `-3` and on, leaving out the names the folder
 *  holds. */
export function freeNames(
  base: string,
  taken: ReadonlySet<string>,
  count: number = NAME_TRIES,
): string[] {
  const names: string[] = [];
  for (let n = 1; names.length < count; n++) {
    const name = numbered(base, n);
    if (!taken.has(name)) names.push(name);
  }
  return names;
}

export interface Written {
  readonly done: Exported;
  /** The name the last write asked for. */
  readonly name: string;
}

/** Writes under each name in turn until one is not refused as taken. */
export async function writeFirstFree(
  names: readonly string[],
  write: (name: string) => Promise<Exported>,
): Promise<Written> {
  let last: Written = { done: { ok: false, error: "file_exists" }, name: names[0] ?? "" };
  for (const name of names) {
    last = { done: await write(name), name };
    if (last.done.error !== "file_exists") return last;
  }
  return last;
}
