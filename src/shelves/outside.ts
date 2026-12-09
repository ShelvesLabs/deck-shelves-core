// An online source's child filter for the games the library does not list: a top-level condition
// on data such a game has no value for says nothing about it. Inside `all` it passes, inside `any`
// it fails, and a game no top-level condition says anything about passes.
import type { Definitions } from "@santojon/resolver";
import { type Condition, type ConditionGroup, isBounded } from "../conditions";

/** The field a game outside the library is told apart by. */
export const IN_LIBRARY = "game.inLibrary";
const inLibrary = (value: boolean): Condition => ({
  field: IN_LIBRARY,
  operator: "equals",
  value,
});

// Every field a definition reads, at any depth of its parts.
export function fieldsIn(value: unknown, out: Set<string>, depth = 0): Set<string> {
  if (depth > 32 || typeof value !== "object" || value === null) return out;
  const field = (value as { field?: unknown }).field;
  if (typeof field === "string") out.add(field);
  for (const part of Object.values(value)) fieldsIn(part, out, depth + 1);
  return out;
}

const isGroup = (c: Condition): c is ConditionGroup => "match" in c;

function fieldsOf(c: Condition, definitions: Definitions): Set<string> {
  if ("filter" in c) return fieldsIn(definitions.filters?.[c.filter]?.condition, new Set());
  return fieldsIn(c, new Set());
}

/** Whether a condition says something about a game outside the library: it reads a field and
 *  only fields such a game has. */
export function speaksOfOutside(
  c: Condition,
  definitions: Definitions,
  outside: ReadonlySet<string>,
): boolean {
  if ("clock" in c) return false;
  if (isGroup(c))
    return (
      c.conditions.length > 0 && c.conditions.every((x) => speaksOfOutside(x, definitions, outside))
    );
  const fields = fieldsOf(c, definitions);
  return fields.size > 0 && [...fields].every((f) => outside.has(f));
}

// An `all` or `any` group as it is; any other condition as the one member of `all`.
const asGroup = (c: Condition): ConditionGroup =>
  isGroup(c) && !isBounded(c) && !c.negate ? c : { match: "all", conditions: [c] };

/** The child filter, so that it reads a game outside the library as said above. */
export function outsideFilter(
  c: Condition | undefined,
  definitions: Definitions,
  outside: ReadonlySet<string>,
): Condition | undefined {
  const group = c && asGroup(c);
  if (!group?.conditions.length) return c;
  const speaks = group.conditions.map((x) => speaksOfOutside(x, definitions, outside));
  const any = group.match === "any";
  const conditions = group.conditions.map((x, i) =>
    speaks[i] ? x : { match: any ? "all" : "any", conditions: [x, inLibrary(any)] },
  ) as Condition[];
  if (any && !speaks.includes(true)) conditions.push(inLibrary(false));
  return { ...group, conditions };
}
