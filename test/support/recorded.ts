// What the core gives for the reference's cases and documents, kept as data: each test compares
// what it gets now with the file, and `vitest run test/recorded -u` writes the files again.
import { readFileSync } from "node:fs";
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

/** The value as a recording's text. */
export const recordedText = (value: unknown) => `${JSON.stringify(value, plain, 1)}\n`;
