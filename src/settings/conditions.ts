// Conditions, as documents of version 3 keep them: a filter condition names a filter type with
// its options, a group joins its conditions by "all" or "any", and either may be negated.
import { readReverse, readSortKeys } from "./sorting";
import { type Doc, dropped, type Issues, isRecord, type Read, readFlag, readOpen } from "./values";

// Deeper groups are dropped; no editor builds anything near this deep.
const MAX_DEPTH = 32;

function readNode(value: Doc, at: string, issues: Issues, depth: number): Doc | undefined {
  if (typeof value.filter === "string" && value.filter !== "") {
    if (isRecord(value.options)) return { filter: value.filter, options: value.options };
    dropped(value.options, `${at}.options`, issues);
    return { filter: value.filter };
  }
  if ((value.match !== "all" && value.match !== "any") || depth >= MAX_DEPTH) return undefined;
  const listed = Array.isArray(value.conditions) ? value.conditions : [];
  if (!Array.isArray(value.conditions)) dropped(value.conditions, `${at}.conditions`, issues);
  const conditions = listed.flatMap(
    (condition, i) => readCondition(condition, `${at}.conditions.${i}`, issues, depth + 1) ?? [],
  );
  return { match: value.match, conditions };
}

// A condition; unset when it is neither a filter condition nor a group.
export function readCondition(
  value: unknown,
  at: string,
  issues: Issues,
  depth = 0,
): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const condition = readNode(value, at, issues, depth);
  if (!condition) {
    issues.push(at);
    return undefined;
  }
  if (readFlag(value.negate, `${at}.negate`, issues)) condition.negate = true;
  return condition;
}

const FILTER_FIELDS: Readonly<Record<string, Read>> = {
  condition: readCondition,
  sort: (value, at, issues) => readSortKeys(value, at, issues),
  sortReverse: readReverse,
};

// A filter source's filter: its condition and sort, any other field kept.
export function readFilter(value: unknown, at: string, issues: Issues): Doc {
  return readOpen(value, FILTER_FIELDS, at, issues);
}
