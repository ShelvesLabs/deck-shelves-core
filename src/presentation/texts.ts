// The screens' texts: one catalog per language, picked from the place's locale. English is in the
// bundle; an edition loads the others from the package's `texts` folder its own way.
import english from "../../texts/en-US.json";
import type { EnvironmentPort } from "../ports";

export type Catalog = Readonly<Record<string, string>>;
/** A language's catalog, as the edition reaches the package's `texts/<language>.json`. */
export type CatalogLoader = (language: string) => Promise<Catalog | undefined>;
export type Translate = (key: string, values?: Readonly<Record<string, unknown>>) => string;

const ENGLISH = "en-US";

/** The languages a catalog ships for, English among them. */
export const LANGUAGES: readonly string[] = [
  "de-DE",
  "en-GB",
  "en-US",
  "es-419",
  "es-ES",
  "fr-CA",
  "fr-FR",
  "it-IT",
  "ja-JP",
  "ko-KR",
  "nl-NL",
  "pl-PL",
  "pt-BR",
  "pt-PT",
  "ru-RU",
  "tr-TR",
  "uk-UA",
  "zh-CN",
  "zh-TW",
];

// The first prefix that matches wins, so a variant comes before its language.
const PREFIXES: readonly (readonly [string, string])[] = [
  ["pt-pt", "pt-PT"],
  ["pt", "pt-BR"],
  ["es-es", "es-ES"],
  ["es", "es-419"],
  ["it", "it-IT"],
  ["fr-ca", "fr-CA"],
  ["fr", "fr-FR"],
  ["de", "de-DE"],
  ["ru", "ru-RU"],
  ["pl", "pl-PL"],
  ["nl", "nl-NL"],
  ["tr", "tr-TR"],
  ["uk", "uk-UA"],
  ["ja", "ja-JP"],
  ["ko", "ko-KR"],
  ["zh", "zh-CN"],
  ["en-gb", "en-GB"],
];

// Chinese in the traditional script, or as written in Taiwan, Hong Kong or Macau, reads the
// traditional catalog rather than the simplified one.
const TRADITIONAL = new Set(["hant", "tw", "hk", "mo"]);

function traditionalChinese(tag: string): boolean {
  const [language, second] = tag.split("-");
  return language === "zh" && second !== undefined && TRADITIONAL.has(second);
}

/** The catalog a locale reads; English for a tag no shipped catalog matches. */
export function languageOf(tag: string | undefined): string {
  const lower = tag?.toLowerCase() ?? "";
  if (traditionalChinese(lower)) return "zh-TW";
  const picked = PREFIXES.find(([prefix]) => lower.startsWith(prefix))?.[1];
  return picked && LANGUAGES.includes(picked) ? picked : ENGLISH;
}

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

/** The lookup over one language's catalog, with English under it. */
export function translator(language: string, catalog: Catalog = english): Translate {
  const rules = new Intl.PluralRules(language);
  const find = (key: string) => catalog[key] ?? (english as Catalog)[key];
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
export function liveTexts(locale: EnvironmentPort["locale"], load?: CatalogLoader) {
  let current = translator(ENGLISH);
  let asked = ENGLISH;
  const listeners = new Set<() => void>();

  async function follow() {
    const language = languageOf(locale?.current());
    if (language === asked) return;
    asked = language;
    const catalog = language === ENGLISH ? english : await load?.(language).catch(() => undefined);
    if (asked !== language || !catalog) return;
    current = translator(language, catalog);
    for (const listener of Array.from(listeners)) listener();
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
