// The values a shelf keeps for the parameters of a plugin's source, by the parameter's name. What
// the source declares is not read here, so a value stays while its plugin is away.
import { TABLE } from "./table";
import { cut, type Doc, dropped, isFiniteNumber, isRecord, type Issues } from "./values";

const LIMITS = TABLE.limits.sourceParams;

/** Whether a stored record's member holds the values of a plugin's source. Their names are the
 *  plugin's, so nothing reads one as a field of the document. */
export const isParams = (record: Doc, key: string): boolean =>
  key === "params" && record.type === "external";

/** What a stored value holds, for a search through a document: a list's items or a record's
 *  members, without the values of a plugin's source. */
export function childrenOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, v]) => (isParams(value, key) ? [] : [v]));
}

/** Text of at most `max` characters, counted as the backend counts them. */
export const isTextUpTo = (value: unknown, max: number): value is string =>
  typeof value === "string" && cut(value, max) === value;

const isTexts = (value: unknown) =>
  Array.isArray(value) &&
  value.length <= LIMITS.maxTexts &&
  value.every((text) => isTextUpTo(text, LIMITS.itemLength));

const isValue = (value: unknown) =>
  typeof value === "boolean" ||
  isFiniteNumber(value) ||
  isTextUpTo(value, LIMITS.textLength) ||
  isTexts(value);

/** A name whose value can be kept: `__proto__` would set the record's prototype. */
export const isParamName = (name: unknown): name is string =>
  name !== "" && name !== "__proto__" && isTextUpTo(name, LIMITS.nameLength);

/** The entries within the bounds, each whole or left out; unset without any. */
export function readParams(value: unknown, at: string, issues: Issues): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const kept = Object.entries(value)
    .filter(([name, given]) => isParamName(name) && isValue(given))
    .slice(0, LIMITS.maxParams);
  if (kept.length === 0) return dropped(value, at, issues);
  if (kept.length < Object.keys(value).length) issues.push(at);
  return Object.fromEntries(kept);
}
