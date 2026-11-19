// Sort keys and their reverse flags, as shelves, smart shelves and filter sources keep them.
import { TABLE } from "./table";
import { cut, dropped, type Issues, readFlag } from "./values";

// One sort key or a chain of them; `without` lists the keys the place does not allow.
export function readSortKeys(
  value: unknown,
  at: string,
  issues: Issues,
  without: readonly string[] = [],
): string | string[] | undefined {
  const usable = (key: unknown): key is string =>
    typeof key === "string" && key !== "" && !without.includes(key);
  if (typeof value === "string") {
    return usable(value) ? cut(value, TABLE.limits.idLength) : dropped(value, at, issues);
  }
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const keys = value.filter(usable).map((key) => cut(key, TABLE.limits.idLength));
  if (keys.length !== value.length) issues.push(at);
  return keys.length > 0 ? keys : undefined;
}

// A reverse flag, or one per key of a chain; a flag of a chain that does not read is off.
export function readReverse(
  value: unknown,
  at: string,
  issues: Issues,
): boolean | boolean[] | undefined {
  if (!Array.isArray(value)) return readFlag(value, at, issues);
  return value.map((flag, i) => readFlag(flag, `${at}.${i}`, issues) ?? false);
}
