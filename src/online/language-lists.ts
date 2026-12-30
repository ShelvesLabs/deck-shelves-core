// A game's language lists as one short text, so the record holds those of a large library: whether
// they are complete, then each list as the number its languages add up to, with the ones outside
// the table spelled after it.
import type { LanguageLists } from "../ports";

/** The lists without their time, which the record keeps beside them. */
export type Lists = Omit<LanguageLists, "at">;

// The place of each language is its bit in what is kept: a new one goes at the end, up to 53.
const TABLE = (
  "en de fr it ko es es-419 zh-CN zh-TW ru th ja pt-BR pt-PT pl da nl fi no sv hu cs ro tr bg el " +
  "ar uk vi"
).split(" ");
const PLACES = new Map(TABLE.map((language, place) => [language, 2 ** place]));
const FLAGS = ["0", "1"];
const LIST = /^([0-9a-z]+)(?::([^/]*))?$/;

function packedList(languages: readonly string[]): string {
  const once = [...new Set(languages)];
  const sum = once.reduce((total, language) => total + (PLACES.get(language) ?? 0), 0);
  const others = once.filter((language) => !PLACES.has(language)).map(encodeURIComponent);
  return sum.toString(36) + (others.length > 0 ? `:${others.join(",")}` : "");
}

function listIn(text: string): string[] | undefined {
  const [, sum, others] = LIST.exec(text) ?? [];
  if (sum === undefined) return undefined;
  const total = Number.parseInt(sum, 36);
  const known = TABLE.filter((_, place) => Math.floor(total / 2 ** place) % 2 === 1);
  return [...known, ...(others?.split(",") ?? []).map(decodeURIComponent)];
}

/** The lists as the record keeps them. */
export const packed = (lists: Lists): string =>
  [
    lists.complete ? "1" : "0",
    ...[lists.interface, lists.audio, lists.subtitles].map(packedList),
  ].join("/");

/** The lists a kept text says; undefined for one that is not lists. */
export function unpacked(text: string): Lists | undefined {
  const [complete, ...rest] = text.split("/");
  const [inInterface, audio, subtitles, more] = rest.map(listIn);
  if (more || !FLAGS.includes(complete ?? "") || !inInterface || !audio || !subtitles)
    return undefined;
  return { complete: complete === "1", interface: inInterface, audio, subtitles };
}
