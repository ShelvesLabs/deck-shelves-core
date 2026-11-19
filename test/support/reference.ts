// The reference data: its inputs and results, and a diff by path for comparing with them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const REFERENCE = join(import.meta.dirname, "..", "fixtures", "reference");

export function fixture<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(join(REFERENCE, path), "utf8")) as T;
}

export function settingsInputs(): [string, unknown][] {
  return readdirSync(join(REFERENCE, "inputs", "settings"))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => [
      name.replace(/\.json$/, ""),
      fixture<{ document: unknown }>(`inputs/settings/${name}`).document,
    ]);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function diffPaths(a: unknown, b: unknown, at = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (isRecord(a) && isRecord(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((key) => diffPaths(a[key], b[key], at ? `${at}.${key}` : key));
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((item, i) => diffPaths(item, b[i], `${at}.${i}`));
  }
  if (isRecord(a) && isRecord(b) === false && b === undefined) return [at];
  return [at];
}
