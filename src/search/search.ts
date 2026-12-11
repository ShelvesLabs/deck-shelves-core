// The search over the screens' places: each target matched by its texts in the user's language
// and in English, ranked by its best match, from an index built at the first search.
import type { EnvironmentPort } from "../ports";
import type { Translate } from "../presentation/texts";

export type Scope = "qam" | "settings" | "about";

/** One place a pick can go: a row, a section, a tab, a heading or a named entity. */
export interface Target {
  readonly id: string;
  /** A text key; an entity gives `name` instead. */
  readonly label?: string;
  /** An entity's name as the user stored it, never translated. */
  readonly name?: string;
  /** The ids of the targets above it, outermost first. */
  readonly path: readonly string[];
  /** What the screen focuses for it. */
  readonly focus: string;
  readonly description?: string;
  /** A text key whose text holds synonyms separated by commas. */
  readonly keywords?: string;
  /** Internal names, matched only while developer mode is on. */
  readonly aliases?: readonly string[];
}

/** A target found, with the labels of its path. */
export interface Hit {
  readonly target: Target;
  readonly label: string;
  readonly path: readonly string[];
}

export interface Texts {
  readonly user: Translate;
  readonly english: Translate;
}

interface Indexed {
  readonly target: Target;
  readonly order: number;
  readonly userLabel: string;
  readonly englishLabel: string;
  readonly words: readonly string[];
  readonly descriptions: readonly string[];
}

export const MIN_QUERY = 2;

/** The form texts are compared in: no accents, folded case, one space for any run of spaces,
 *  hyphens, underscores, slashes and dots. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s\-_/.]+/g, " ")
    .trim();
}

// A key with no text comes back as the key itself; it says nothing.
const textOf = (t: Translate, key: string | undefined) => {
  if (!key) return "";
  const text = t(key);
  return text === key ? "" : text;
};

const bothOf = (texts: Texts, key: string | undefined) =>
  [...new Set([textOf(texts.user, key), textOf(texts.english, key)])].filter(Boolean);

const synonyms = (text: string) => text.split(",").map(plain).filter(Boolean);

function indexed(target: Target, order: number, texts: Texts, technical: boolean): Indexed {
  const label = (t: Translate) => plain(target.name ?? textOf(t, target.label));
  const keywords = bothOf(texts, target.keywords).flatMap(synonyms);
  const aliases = technical ? (target.aliases ?? []).map(plain) : [];
  return {
    target,
    order,
    userLabel: label(texts.user),
    englishLabel: label(texts.english),
    words: [...keywords, ...aliases],
    descriptions: bothOf(texts, target.description).map(plain),
  };
}

function inOrder(text: string, query: string): boolean {
  let at = 0;
  for (const letter of text) if (letter === query[at]) at++;
  return at >= query.length;
}

const holding = (texts: readonly string[], query: string) => texts.some((t) => t.includes(query));

// The classes a target matches by, best first; the first that holds is its rank.
const CLASSES: readonly ((entry: Indexed, query: string) => boolean)[] = [
  (e, q) => e.userLabel === q,
  (e, q) => e.userLabel.startsWith(q),
  (e, q) => e.englishLabel === q,
  (e, q) => holding([e.userLabel, e.englishLabel], q),
  (e, q) => holding(e.words, q),
  (e, q) => holding(e.descriptions, q),
  (e, q) => inOrder(e.userLabel, q) || inOrder(e.englishLabel, q),
];

const classOf = (entry: Indexed, query: string) => CLASSES.findIndex((test) => test(entry, query));

/** The targets the query finds, best first, at most `limit`. */
function ranked(entries: readonly Indexed[], query: string, limit: number): Indexed[] {
  const q = plain(query);
  if (q.length < MIN_QUERY) return [];
  return entries
    .map((entry) => ({ entry, rank: classOf(entry, q) }))
    .filter(({ rank }) => rank >= 0)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.entry.userLabel.length - b.entry.userLabel.length ||
        a.entry.order - b.entry.order,
    )
    .slice(0, limit)
    .map(({ entry }) => entry);
}

export interface SearchIndexOptions {
  /** The scope's targets from the screens' declarations, entities apart. */
  readonly targets: () => readonly Target[];
  /** The entities of each kind, read again only after that kind changes. */
  readonly entities?: Readonly<Record<string, () => readonly Target[]>>;
  readonly texts: () => Texts;
  /** Developer mode: internal names match too. */
  readonly technical?: () => boolean;
  readonly limit: number;
}

export interface SearchIndex {
  search(query: string): Hit[];
  /** A target by its id, with its label in the user's language. */
  find(id: string): Hit | undefined;
  /** The language changed: the texts are read again at the next search. */
  dropTexts(): void;
  /** One kind of entity changed: only its entities are read again. */
  dropEntities(kind: string): void;
}

/** A scope's index, built at its first search and kept until dropped. */
export function searchIndex(o: SearchIndexOptions): SearchIndex {
  let declared: readonly Target[] | undefined;
  const entities = new Map<string, readonly Target[]>();
  let entries: Indexed[] | undefined;
  let byId = new Map<string, Indexed>();

  const kinds = () => Object.entries(o.entities ?? {});
  const entitiesOf = ([kind, read]: [string, () => readonly Target[]]) => {
    if (!entities.has(kind)) entities.set(kind, read());
    return entities.get(kind) ?? [];
  };

  function build(): Indexed[] {
    declared ??= o.targets();
    const texts = o.texts();
    const technical = o.technical?.() === true;
    const all = [...declared, ...kinds().flatMap(entitiesOf)];
    entries = all.map((target, i) => indexed(target, i, texts, technical));
    byId = new Map(entries.map((entry) => [entry.target.id, entry]));
    return entries;
  }

  const labelOf = (id: string) => {
    const entry = byId.get(id);
    return entry?.target.name ?? textOf(o.texts().user, entry?.target.label);
  };

  const hitOf = (target: Target): Hit => ({
    target,
    label: labelOf(target.id),
    path: target.path.map(labelOf).filter(Boolean),
  });

  return {
    search(query) {
      return ranked(entries ?? build(), query, o.limit).map(({ target }) => hitOf(target));
    },
    find(id) {
      if (!entries) build();
      const entry = byId.get(id);
      return entry && hitOf(entry.target);
    },
    dropTexts() {
      entries = undefined;
    },
    dropEntities(kind) {
      entities.delete(kind);
      entries = undefined;
    },
  };
}

export const TYPING_MS = 150;

export interface TypedSearch {
  /** The query changed; its results come once it stays the same for a moment. */
  ask(query: string): void;
  stop(): void;
}

/** Searches once the query stops changing; a newer query drops what an older one would show. */
export function typedSearch(
  timers: EnvironmentPort["timers"],
  search: (query: string) => Hit[],
  show: (hits: Hit[], query: string) => void,
): TypedSearch {
  let cancel: (() => void) | undefined;
  const stop = () => {
    cancel?.();
    cancel = undefined;
  };
  return {
    ask(query) {
      stop();
      cancel = timers.set(TYPING_MS, () => {
        cancel = undefined;
        show(search(query), query);
      });
    },
    stop,
  };
}
