// The short descriptions the screens got, kept in the Storage port per language, so the next start
// shows them at once and without network: at most 1,500 games, the first written leaving first.
import type { EnvironmentPort, StoragePort } from "../ports";

export const MAX_KEPT = 1500;
const WRITE_MS = 1500;

export interface KeptDescriptions {
  get(appId: number): Promise<string | undefined>;
  keep(appId: number, short: string): void;
  /** Forgets them all, and removes the record of the language in use. */
  clear(): Promise<void>;
  /** Writes what is waiting; nothing is kept after it. */
  stop(): void;
}

type Book = Map<number, string>;

/** The user's language as a record's name: letters, digits and hyphens, `en` without one. */
export const languageOf = (tag: string | undefined) =>
  (tag ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "") || "en";

export const descriptionsKey = (language: string) => `descriptions-v1:${language}`;

const isEntry = (entry: unknown): entry is [number, string] =>
  Array.isArray(entry) && Number.isInteger(entry[0]) && typeof entry[1] === "string";

// Kept as pairs, in the order they were written.
async function readBook(storage: StoragePort | undefined, language: string): Promise<Book> {
  const raw = await storage?.read(descriptionsKey(language)).catch(() => undefined);
  return new Map(Array.isArray(raw) ? raw.filter(isEntry) : []);
}

function add(book: Book, appId: number, short: string) {
  book.set(appId, short);
  for (const oldest of book.keys()) {
    if (book.size <= MAX_KEPT) break;
    book.delete(oldest);
  }
}

export function keptDescriptions(
  storage: StoragePort | undefined,
  environment: Pick<EnvironmentPort, "locale" | "timers">,
): KeptDescriptions {
  const books = new Map<string, Promise<Book>>();
  const waiting = new Set<string>();
  let cancel: (() => void) | undefined;
  let stopped = false;
  const language = () => languageOf(environment.locale?.current());
  const bookOf = (lang: string) => {
    const book = books.get(lang) ?? readBook(storage, lang);
    books.set(lang, book);
    return book;
  };
  const write = () => {
    cancel = undefined;
    for (const lang of waiting)
      void bookOf(lang).then((book) =>
        storage?.write(descriptionsKey(lang), [...book]).catch(() => {}),
      );
    waiting.clear();
  };
  return {
    get: async (appId) => (await bookOf(language())).get(appId),
    keep(appId, short) {
      if (stopped) return;
      const lang = language();
      void bookOf(lang).then((book) => add(book, appId, short));
      waiting.add(lang);
      cancel ??= environment.timers.set(WRITE_MS, write);
    },
    async clear() {
      cancel?.();
      cancel = undefined;
      waiting.clear();
      books.clear();
      await storage?.remove(descriptionsKey(language())).catch(() => {});
    },
    stop() {
      stopped = true;
      cancel?.();
      if (cancel) write();
    },
  };
}
