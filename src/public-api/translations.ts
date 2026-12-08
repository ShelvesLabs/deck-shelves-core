// The texts plugins give through the public API, by the language tag each names. The first text a
// tag gets for a key stays; the screens look the shipped catalogs up before these.

export interface PluginTexts {
  add(locale: unknown, dict: unknown): void;
  /** A plugin's text for `key` in a catalog language: under its tag, else its language alone. */
  find(language: string, key: string): string | undefined;
}

const isDict = (dict: unknown): dict is Readonly<Record<string, unknown>> =>
  typeof dict === "object" && dict !== null;

function keepNew(table: Map<string, string>, dict: Readonly<Record<string, unknown>>) {
  for (const [key, text] of Object.entries(dict))
    if (typeof text === "string" && !table.has(key)) table.set(key, text);
}

export function pluginTexts(): PluginTexts {
  const byTag = new Map<string, Map<string, string>>();
  const tableOf = (tag: string) => {
    const found = byTag.get(tag);
    if (found) return found;
    const made = new Map<string, string>();
    byTag.set(tag, made);
    return made;
  };
  return {
    add(locale, dict) {
      if (typeof locale === "string" && locale && isDict(dict))
        keepNew(tableOf(locale.toLowerCase()), dict);
    },
    find(language, key) {
      const tag = language.toLowerCase();
      return byTag.get(tag)?.get(key) ?? byTag.get(tag.split("-")[0] ?? tag)?.get(key);
    },
  };
}
