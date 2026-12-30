// The texts plugins give through the public API, by the language tag each names. For a key, the
// first text given that still stands wins; the screens look the shipped catalogs up before these.

export interface PluginTexts {
  /** Adds a dictionary to a tag; returns the call that takes it back out. */
  add(locale: unknown, dict: unknown): () => void;
  /** A plugin's text for `key` in a catalog language: under its tag, else its language alone. */
  find(language: string, key: string): string | undefined;
}

interface Given {
  readonly tag: string;
  readonly texts: ReadonlyMap<string, string>;
}

const isDict = (dict: unknown): dict is Readonly<Record<string, unknown>> =>
  typeof dict === "object" && dict !== null;

const textsOf = (dict: Readonly<Record<string, unknown>>) =>
  new Map(
    Object.entries(dict).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
  );

export function pluginTexts(): PluginTexts {
  const given: Given[] = [];
  const textIn = (tag: string, key: string) =>
    given.find((g) => g.tag === tag && g.texts.has(key))?.texts.get(key);
  return {
    add(locale, dict) {
      if (typeof locale !== "string" || !locale || !isDict(dict)) return () => {};
      const entry: Given = { tag: locale.toLowerCase(), texts: textsOf(dict) };
      given.push(entry);
      return () => {
        if (given.includes(entry)) given.splice(given.indexOf(entry), 1);
      };
    },
    find(language, key) {
      const tag = language.toLowerCase();
      return textIn(tag, key) ?? textIn(tag.split("-")[0] ?? tag, key);
    },
  };
}
