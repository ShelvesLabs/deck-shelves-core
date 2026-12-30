// What the core gives for the reference's cases and documents, kept as data: each test compares
// what it gets now with the file, and `vitest run test/recorded -u` writes the files again.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const RECORDED = join(import.meta.dirname, "..", "fixtures", "recorded");

export const recordedFile = (name: string) => join(RECORDED, `${name}.json`);

export function recordedInput<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(RECORDED, "inputs", `${name}.json`), "utf8")) as T;
}

const plain = (_key: string, value: unknown) => {
  if (value instanceof Map) return Object.fromEntries(value);
  if (value instanceof Set) return [...value];
  return value;
};

// A record's keys in the order the recording has them, any other after: two records with the same
// content give the same text.
function ordered(value: unknown, like: unknown): unknown {
  if (Array.isArray(value)) return value.map((item, i) => ordered(item, (like as unknown[])?.[i]));
  if (typeof value !== "object" || value === null) return value;
  const template = (typeof like === "object" && like !== null ? like : {}) as Record<
    string,
    unknown
  >;
  const record = value as Record<string, unknown>;
  const keys = [...Object.keys(template).filter((key) => key in record), ...Object.keys(record)];
  return Object.fromEntries(
    [...new Set(keys)].map((key) => [key, ordered(record[key], template[key])]),
  );
}

/** The value with each record's keys in the order its recording has them. */
export function likeRecorded<T>(name: string, value: T): T {
  if (!existsSync(recordedFile(name))) return value;
  const recording = JSON.parse(readFileSync(recordedFile(name), "utf8"));
  return ordered(JSON.parse(recordedText(value)), recording) as T;
}

/** The value as a recording's text. */
export const recordedText = (value: unknown) => `${JSON.stringify(value, plain, 1)}\n`;
