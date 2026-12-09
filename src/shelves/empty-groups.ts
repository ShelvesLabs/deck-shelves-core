// An `all` or `any` group stored without conditions never hides the library: it passes every app,
// negated or not, as stored shelves expect it. The Engine reads an `any` group without conditions
// as failing, and a negated `all` one too, so a request takes each as a group that passes.
import { type Condition, isBounded } from "../conditions";
import { COMPOSITES } from "../settings/conditions";
import { isRecord, type Stored } from "../settings/values";

const PASSES: Condition = { match: "all", conditions: [] };
// Stored conditions are read no deeper.
const MAX_DEPTH = 32;

const each = (conditions: readonly unknown[], depth: number) =>
  conditions.map((member) => passEmptyGroups(member, depth + 1));

// A weighted group without conditions follows its threshold, and a count group its bounds.
function group(stored: Stored, conditions: readonly unknown[], depth: number): unknown {
  if (conditions.length === 0 && !isBounded(stored)) return PASSES;
  return { ...stored, conditions: each(conditions, depth) };
}

// A composite filter type keeps its conditions in its options; another type's options are its own.
function composite(stored: Stored, depth: number): unknown {
  const kept = stored.options?.conditions;
  if (!COMPOSITES.has(String(stored.filter)) || !Array.isArray(kept)) return stored;
  return { ...stored, options: { ...stored.options, conditions: each(kept, depth) } };
}

/** A stored condition as a request takes it, at any depth of its groups, up to 32 levels. */
export function passEmptyGroups(stored: unknown, depth = 0): unknown {
  if (!isRecord(stored) || depth > MAX_DEPTH) return stored;
  const node = stored as Stored;
  if (!("match" in node)) return composite(node, depth);
  // Conditions that are not a list are none, as the document reads them.
  return group(node, Array.isArray(node.conditions) ? node.conditions : [], depth);
}
