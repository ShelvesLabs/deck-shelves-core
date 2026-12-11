// When a rule tree holds: as a shelf's visibility, pin or collapse rule, and as a profile trigger.
// Each rule reads through its kind's alias and the Engine evaluates the tree over the device's
// cells, so a plugin's rule kind and an official one take the same path.
import type { AliasCondition } from "@deck-shelves/api";
import {
  type Clock,
  type Condition,
  evaluate,
  expandCondition,
  type FilterCondition,
  nextChange,
  type Snapshot,
} from "@santojon/resolver";
import type { RuleDefinition } from "../shelves/aliases";
import { type Prepared, prepared } from "../shelves/prepared";

export interface Rule {
  readonly kind?: unknown;
  readonly not?: unknown;
  readonly [option: string]: unknown;
}

export interface RuleTree {
  readonly mode?: unknown;
  readonly rules?: unknown;
}

/** A smart shelf's visibility: its rules, else its hours and days. */
export interface Windowed {
  readonly visibility?: unknown;
  readonly visibleHours?: unknown;
  readonly visibleDaysOfWeek?: unknown;
}

/** The entity the device's cells sit on in the snapshot. */
export const DEVICE = 0;

const PASSES: Condition = { match: "all", conditions: [] };
const FAILS: Condition = { match: "any", conditions: [PASSES], negate: true };

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const rulesOf = (tree: unknown): readonly unknown[] =>
  isRecord(tree) && Array.isArray(tree.rules) ? tree.rules : [];
const weekdays = (days: unknown): Condition => ({
  clock: "weekday",
  operator: "isAnyOf",
  value: days,
});

// A smart shelf's hours pass when one range holds on its days; a range without days of its own
// stands on the shelf's days, and once one is reached on a day they leave out, none after counts.
function windowCondition(hours: unknown, days: unknown): Condition {
  const ranges = !hours ? [] : Array.isArray(hours) ? hours : [hours];
  const allowed = Array.isArray(days) ? weekdays(days) : PASSES;
  if (ranges.length === 0) return allowed;
  const before: Condition[] = [];
  const after: Condition[] = [];
  for (const range of ranges) {
    const r = isRecord(range) ? range : {};
    const hour: Condition = { clock: "hour", operator: "within", value: [r.start, r.end] };
    const own = Array.isArray(r.days) ? r.days : undefined;
    if (!own) after.push(hour);
    else
      (after.length > 0 ? after : before).push({ match: "all", conditions: [weekdays(own), hour] });
  }
  if (after.length === 0) return { match: "any", conditions: before };
  return {
    match: "any",
    conditions: [
      ...before,
      { match: "all", conditions: [allowed, { match: "any", conditions: after }] },
    ],
  };
}

export interface Judge {
  /** Whether the kind has an alias. */
  known(kind: string): boolean;
  /** A visibility, pin or collapse tree: true without rules; a kind nobody defines matches. */
  holds(tree: unknown, clock: Clock): boolean;
  /** A trigger: only on evidence, so a rule without its reading or kind never matches. */
  triggers(tree: unknown, clock: Clock): boolean;
  /** The next local hour start at which `holds` changes. */
  nextChange(tree: unknown, clock: Clock): number | undefined;
  /** A smart shelf, with its recipe's hours when it sets none. */
  shows(entry: Windowed, clock: Clock, recipeHours?: unknown): boolean;
  nextShowChange(entry: Windowed, clock: Clock, recipeHours?: unknown): number | undefined;
}

type Rules = Readonly<Record<string, RuleDefinition>>;
type Reading = Prepared<{ filters: Record<string, { condition: AliasCondition }> }>;

interface Readings {
  readonly rules: Rules;
  readonly conditions: Reading;
  readonly evidence: Reading;
}

// Each kind's condition or evidence as a filter type, with what its alias's members ask.
function readingOf(rules: Rules, part: "condition" | "evidence"): Reading {
  const filters: Record<string, { condition: AliasCondition }> = {};
  for (const [kind, rule] of Object.entries(rules)) {
    const condition = rule[part];
    if (condition) filters[kind] = { condition };
  }
  return prepared({ filters });
}

const expanded = (reading: Reading, c: FilterCondition, clock: Clock): Condition =>
  expandCondition(reading.condition(c) ?? c, reading.definitions, clock);

const undefinedRule = (kind: string, negate: boolean, trigger: boolean): Condition =>
  trigger ? { filter: kind } : negate ? FAILS : PASSES;

function readRule(r: Readings, rule: unknown, clock: Clock, trigger: boolean): Condition {
  const options = isRecord(rule) ? rule : {};
  const kind = String(options.kind || "");
  const negate = options.not === true;
  if (!Object.hasOwn(r.rules, kind)) return undefinedRule(kind, negate, trigger);
  const read = expanded(r.conditions, { filter: kind, options, negate }, clock);
  if (!trigger || !r.rules[kind]?.evidence) return read;
  const shown = expanded(r.evidence, { filter: kind, options }, clock);
  return { match: "all", conditions: [shown, read] };
}

export function judge(rules: Rules, device: Snapshot): Judge {
  const readings: Readings = {
    rules,
    conditions: readingOf(rules, "condition"),
    evidence: readingOf(rules, "evidence"),
  };
  const ruleCondition = (rule: unknown, clock: Clock, trigger: boolean) =>
    readRule(readings, rule, clock, trigger);

  function treeCondition(tree: unknown, clock: Clock, trigger: boolean): Condition {
    const listed = rulesOf(tree);
    if (listed.length === 0) return trigger ? FAILS : PASSES;
    return {
      match: isRecord(tree) && tree.mode === "all" ? "all" : "any",
      conditions: listed.map((rule) => ruleCondition(rule, clock, trigger)),
    };
  }

  function entryCondition(entry: Windowed, clock: Clock, recipeHours: unknown): Condition {
    if (rulesOf(entry.visibility).length > 0) return treeCondition(entry.visibility, clock, false);
    return windowCondition(entry.visibleHours ?? recipeHours, entry.visibleDaysOfWeek);
  }

  const holds = (c: Condition, clock: Clock) => evaluate(c, DEVICE, device, clock) !== false;

  return {
    known: (kind) => Object.hasOwn(rules, kind),
    holds: (tree, clock) => holds(treeCondition(tree, clock, false), clock),
    triggers: (tree, clock) =>
      evaluate(treeCondition(tree, clock, true), DEVICE, device, clock) === true,
    nextChange: (tree, clock) =>
      nextChange(treeCondition(tree, clock, false), DEVICE, device, clock),
    shows: (entry, clock, recipeHours) => holds(entryCondition(entry, clock, recipeHours), clock),
    nextShowChange: (entry, clock, recipeHours) =>
      nextChange(entryCondition(entry, clock, recipeHours), DEVICE, device, clock),
  };
}
