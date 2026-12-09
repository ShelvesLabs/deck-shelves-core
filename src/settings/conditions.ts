// Conditions, as documents of version 3 keep them: a filter condition names a filter type with
// its options, a field condition tests a field, a group joins its conditions by "all" or "any",
// and any of them may be negated. A composite filter type keeps its own conditions in its
// options, and the weighted one a weight beside each.
import { readReverse, readSortKeys } from "./sorting";
import {
  type Doc,
  dropped,
  type Issues,
  isFiniteNumber,
  isRecord,
  type Read,
  readFlag,
  readOpen,
} from "./values";

// Deeper groups are dropped; no editor builds anything near this deep.
const MAX_DEPTH = 32;
/** The filter types that keep their own conditions in their options. */
export const COMPOSITES: ReadonlySet<string> = new Set([
  "weightedFilter",
  "priorityFilter",
  "exclusionGroup",
]);
const MAX_TEXT = 256;
const MAX_ITEMS = 64;

const scalar = (v: unknown) =>
  typeof v === "boolean" ||
  isFiniteNumber(v) ||
  (typeof v === "string" && [...v].length <= MAX_TEXT);
const storable = (v: unknown) =>
  scalar(v) || (Array.isArray(v) && v.length <= MAX_ITEMS && v.every(scalar));

function readComposite(options: Doc, at: string, issues: Issues, depth: number): Doc {
  const listed = Array.isArray(options.conditions) ? options.conditions : [];
  const weights = Array.isArray(options.weights) ? options.weights : undefined;
  const conditions: Doc[] = [];
  const kept: number[] = [];
  listed.forEach((item, i) => {
    const condition = readCondition(item, `${at}.conditions.${i}`, issues, depth + 1);
    if (!condition) return;
    conditions.push(condition);
    const weight = weights?.[i];
    kept.push(isFiniteNumber(weight) ? weight : 1);
  });
  const out: Doc = { ...options, conditions };
  if (weights) out.weights = kept;
  return out;
}

function readField(value: Doc, at: string, issues: Issues): Doc {
  const node: Doc = { field: value.field, operator: value.operator };
  if (storable(value.value)) node.value = value.value;
  else dropped(value.value, `${at}.value`, issues);
  if (readFlag(value.matchCase, `${at}.matchCase`, issues)) node.matchCase = true;
  return node;
}

function readNode(value: Doc, at: string, issues: Issues, depth: number): Doc | undefined {
  if (typeof value.filter === "string" && value.filter !== "") {
    if (!isRecord(value.options)) {
      dropped(value.options, `${at}.options`, issues);
      return { filter: value.filter };
    }
    const options = COMPOSITES.has(value.filter)
      ? readComposite(value.options, `${at}.options`, issues, depth)
      : value.options;
    return { filter: value.filter, options };
  }
  const named = (v: unknown) => typeof v === "string" && v !== "";
  if (named(value.field) && named(value.operator)) return readField(value, at, issues);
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
