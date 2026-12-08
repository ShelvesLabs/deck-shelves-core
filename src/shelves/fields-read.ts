// The fields a stored shelf reads: those its conditions name, through the definitions of their
// types, and those its sort keys order by. What the data behind them needs is asked first.
import type { Definitions } from "@santojon/resolver";
import { fieldsIn } from "./outside";

function walk(value: unknown, definitions: Definitions, out: Set<string>, depth = 0): void {
  if (depth > 32 || typeof value !== "object" || value === null) return;
  const { filter, field } = value as { filter?: unknown; field?: unknown };
  if (typeof filter === "string") fieldsIn(definitions.filters?.[filter]?.condition, out);
  if (typeof field === "string") out.add(field);
  for (const part of Object.values(value)) walk(part, definitions, out, depth + 1);
}

export function fieldsRead(
  stored: unknown,
  sortKeys: readonly string[],
  definitions: Definitions,
): Set<string> {
  const out = new Set<string>();
  walk(stored, definitions, out);
  for (const key of sortKeys) {
    const sort = definitions.sorts?.[key];
    if (sort) fieldsIn(sort.parts, out);
    else out.add(key);
  }
  return out;
}
