// The screens' texts: one catalog per language, picked from the place's locale. English is in the
// bundle; an edition loads the others from the package's `texts` folder its own way.
import english from "../../texts/en-US.json";
import { ENGLISH, languageOf } from "../languages";
import type { EnvironmentPort } from "../ports";
import type { PluginTexts } from "../public-api/translations";

export { LANGUAGES, languageOf } from "../languages";

/** A language's texts, by key. */
export type Catalog = Readonly<Record<string, string>>;
/** A language's catalog, as the edition reaches the package's `texts/<language>.json`. */
export type CatalogLoader = (language: string) => Promise<Catalog | undefined>;
/**
 * Looks a key up in the current language, filling `{{name}}` from `values`; a `count` picks the
 * plural form. A key without text comes back as itself.
 */
export type Translate = (key: string, values?: Readonly<Record<string, unknown>>) => string;

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

/** The lookup over one language's catalog, then the plugins' texts for it, with English and the
 *  plugins' English under them. */
export function translator(
  language: string,
  catalog: Catalog = english,
  plugins?: PluginTexts,
): Translate {
  const rules = new Intl.PluralRules(language);
  const find = (key: string) =>
    catalog[key] ??
    plugins?.find(language, key) ??
    (english as Catalog)[key] ??
    plugins?.find(ENGLISH, key);
  return (key, values) => {
    const count = values?.count;
    const text =
      (typeof count === "number"
        ? (find(`${key}_${rules.select(count)}`) ?? find(`${key}_other`))
        : undefined) ??
      find(key) ??
      key;
    return values
      ? text.replace(PLACEHOLDER, (_, name: string) => {
          const value = values[name];
          return value === undefined || value === null ? "" : String(value);
        })
      : text;
  };
}

/** The texts in the place's language now, and a notice when the language changes. */
export function liveTexts(
  locale: EnvironmentPort["locale"],
  load?: CatalogLoader,
  plugins?: PluginTexts,
) {
  let current = translator(ENGLISH, english, plugins);
  let asked = ENGLISH;
  const listeners = new Set<() => void>();

  const catalogOf = async (language: string): Promise<Catalog | undefined> =>
    language === ENGLISH ? english : load?.(language).catch(() => undefined);
  const tellAll = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  async function follow() {
    const language = languageOf(locale?.current());
    if (language === asked) return;
    asked = language;
    const catalog = await catalogOf(language);
    if (asked !== language || !catalog) return;
    current = translator(language, catalog, plugins);
    tellAll();
  }

  const stop = locale?.subscribe(() => void follow());
  const ready = follow();
  return {
    ready,
    current: () => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop: () => stop?.(),
  };
}

export type LiveTexts = ReturnType<typeof liveTexts>;
