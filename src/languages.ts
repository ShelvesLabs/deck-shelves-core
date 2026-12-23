// The languages the screens' catalogs ship for, and the one a locale reads.

export const ENGLISH = "en-US";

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

/**
 * The catalog each regional variant builds on. Every variant keeps every key of its base, so an
 * edition may ship a variant as only the texts that differ and lay them over the base on loading.
 */
export const VARIANT_BASES: Readonly<Record<string, string>> = {
  "en-GB": "en-US",
  "es-419": "es-ES",
  "fr-CA": "fr-FR",
  "pt-PT": "pt-BR",
};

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
