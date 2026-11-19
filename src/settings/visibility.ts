// Visibility trees: when a shelf shows, moves to the front or collapses, and a trigger's rules.
import { TABLE } from "./table";
import { cut, type Doc, dropped, type Issues, isFiniteNumber, isRecord } from "./values";

const isScalar = (value: unknown): boolean =>
  typeof value === "boolean" || typeof value === "string" || isFiniteNumber(value);

function readRule(value: unknown): Doc[] {
  if (!isRecord(value) || typeof value.kind !== "string" || value.kind === "") return [];
  const { kindLength, maxListItems } = TABLE.limits.visibility;
  const rule: Doc = { kind: cut(value.kind, kindLength) };
  for (const [key, param] of Object.entries(value)) {
    if (key === "kind" || key === "__proto__") continue;
    if (isScalar(param)) rule[cut(key, kindLength)] = param;
    else if (Array.isArray(param)) {
      rule[cut(key, kindLength)] = param.filter(isScalar).slice(0, maxListItems);
    }
  }
  return [rule];
}

// A visibility tree: unset when no rule in it can be used.
export function readTree(value: unknown, at: string, issues: Issues): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const listed = Array.isArray(value.rules) ? value.rules : [];
  const rules = listed.flatMap(readRule).slice(0, TABLE.limits.visibility.maxRules);
  if (rules.length !== listed.length) issues.push(`${at}.rules`);
  if (rules.length === 0) return undefined;
  const mode = value.mode === "all" ? "all" : "any";
  if (value.mode != null && value.mode !== mode) issues.push(`${at}.mode`);
  return { mode, rules };
}
