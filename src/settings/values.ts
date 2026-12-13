// Readers of single values. Each answers the value as the model keeps it, or undefined for unset,
// and records the path of a value it had to change or drop. null always reads as unset.
import { type FieldRule, TABLE } from "./table";

export type Doc = Record<string, unknown>;

/**
 * A shelf, a smart shelf or one of their sources as stored. The members the readers walk are
 * typed; each one is still checked where it is read.
 */
export interface Stored {
  [key: string]: unknown;
  shelves?: Stored[];
  smartShelves?: Stored[];
  sources?: Stored[];
  source?: Stored;
  filter?: Stored;
  options?: Stored;
  conditions?: Stored[];
  smartParams?: Stored;
  compositeModes?: unknown[];
  manualOrder?: number[];
  hiddenAppIds?: number[];
  limit?: number;
}
export type Issues = string[];
export type Read = (value: unknown, at: string, issues: Issues) => unknown;

export function isRecord(value: unknown): value is Doc {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function hasOwn(object: object, key: string): boolean {
  return Object.hasOwn(object, key);
}

export function isAppId(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value > 0;
}

// Drops a value: records it when it was there to read.
export function dropped(value: unknown, at: string, issues: Issues): undefined {
  if (value != null) issues.push(at);
  return undefined;
}

// `+ 0` turns -0 into 0, which JSON writes the same but equality does not treat alike.
const whole = (n: number): number => Math.trunc(n) + 0;

export function readFlag(value: unknown, at: string, issues: Issues): boolean | undefined {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  return dropped(value, at, issues);
}

export function readWhole(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): number | undefined {
  if (!isFiniteNumber(value)) return dropped(value, at, issues);
  const n = Math.min(Math.max(whole(value), rule?.min ?? -Infinity), rule?.max ?? Infinity);
  if (n !== value) issues.push(at);
  return n;
}

// A clock: a finite number from 0, kept as its whole part.
export function readClock(value: unknown, at: string, issues: Issues): number | undefined {
  return isFiniteNumber(value) && value >= 0 ? whole(value) : dropped(value, at, issues);
}

export function readOneOf(
  value: unknown,
  values: readonly string[] | undefined,
  at: string,
  issues: Issues,
): string | undefined {
  return typeof value === "string" && values?.includes(value) ? value : dropped(value, at, issues);
}

// At most `max` characters, counted as code points as the backend counts them.
export function cut(text: string, max = Infinity): string {
  if (text.length <= max) return text;
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join("");
}

export function readText(
  value: unknown,
  maxLength: number | undefined,
  at: string,
  issues: Issues,
): string | undefined {
  if (typeof value !== "string") return dropped(value, at, issues);
  const text = cut(value, maxLength);
  if (text !== value) issues.push(at);
  return text;
}

// A non-empty text, trimmed: names and titles.
export function readName(
  value: unknown,
  maxLength: number | undefined,
  at: string,
  issues: Issues,
): string | undefined {
  if (typeof value !== "string") return dropped(value, at, issues);
  const name = cut(value.trim(), maxLength).trim();
  if (name !== value) issues.push(at);
  return name === "" ? undefined : name;
}

export function readTexts(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): string[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const texts = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => cut(item, rule?.maxLength))
    .slice(0, rule?.maxItems);
  if (texts.length !== value.length || texts.some((text, i) => text !== value[i])) {
    issues.push(at);
  }
  return texts;
}

/** Ids, each once; one of another kind or longer than the rule allows is dropped. */
export function readIdList(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): string[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const limit = rule?.maxLength ?? Number.POSITIVE_INFINITY;
  const fits = (item: unknown): item is string => typeof item === "string" && item.length <= limit;
  const ids = [...new Set(value.filter(fits))];
  if (ids.length !== value.length) issues.push(at);
  return ids;
}

export function readAppIds(value: unknown, at: string, issues: Issues): number[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const ids = value.filter(isAppId);
  if (ids.length !== value.length) issues.push(at);
  return ids;
}

// Bytes of the value as compact JSON, or undefined when it does not serialize.
function serializedSize(value: unknown): number | undefined {
  try {
    const json = JSON.stringify(value);
    return typeof json === "string" ? new TextEncoder().encode(json).length : undefined;
  } catch {
    return undefined;
  }
}

// Copies the fields `declared` does not name, within the bounds the backend keeps too.
export function keepUnknown(raw: Doc, out: Doc, declared: Readonly<Record<string, unknown>>): void {
  const { maxKeys, maxKeyLength, maxBytes } = TABLE.limits.unknownFields;
  let kept = 0;
  for (const [key, value] of Object.entries(raw)) {
    // `__proto__` would set the prototype instead of a field.
    if (hasOwn(declared, key) || key === "__proto__") continue;
    if (Array.from(key).length > maxKeyLength) continue;
    if (kept >= maxKeys) break;
    const size = serializedSize(value);
    if (size === undefined || size > maxBytes) continue;
    out[key] = value;
    kept += 1;
  }
}

// Reads each declared field of `raw`; a field read as unset takes its rule's default.
export function readFields(
  raw: Doc,
  fields: Readonly<Record<string, Read>>,
  rules: Readonly<Record<string, FieldRule>>,
  at: string,
  issues: Issues,
): Doc {
  const out: Doc = {};
  for (const [name, read] of Object.entries(fields)) {
    const value = read(raw[name], at ? `${at}.${name}` : name, issues);
    const final = value === undefined ? rules[name]?.default : value;
    if (final !== undefined) out[name] = value === undefined ? structuredClone(final) : final;
  }
  return out;
}

// Reads the declared fields of an object and keeps any other field as it is.
export function readOpen(
  value: unknown,
  fields: Readonly<Record<string, Read>>,
  at: string,
  issues: Issues,
): Doc {
  if (!isRecord(value)) {
    dropped(value, at, issues);
    return {};
  }
  const out: Doc = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === "__proto__") continue;
    const read = hasOwn(fields, key) ? fields[key] : undefined;
    const kept = read ? read(raw, `${at}.${key}`, issues) : raw;
    if (kept !== undefined) out[key] = kept;
  }
  return out;
}
