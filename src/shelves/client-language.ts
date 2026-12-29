// A condition on the client's own language: its stored `current` reads as the language the place
// gives, at any depth of the condition. Where the place gives none it stays, and the type, which
// cannot read it, gives no game.
import { isRecord } from "../settings/values";
import { LANGUAGE_TYPE } from "./language-asks";
import type { Aliases, Prepared } from "./prepared";

/** The stored language that stands for the client's. */
export const CURRENT_LANGUAGE = "current";
const MAX_DEPTH = 32;

const onCurrent = (node: Record<string, unknown>) =>
  node.filter === LANGUAGE_TYPE &&
  isRecord(node.options) &&
  node.options.language === CURRENT_LANGUAGE;

function spoken(value: unknown, language: string, depth: number): unknown {
  if (depth > MAX_DEPTH || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((part) => spoken(part, language, depth + 1));
  const node = value as Record<string, unknown>;
  if (onCurrent(node)) return { ...node, options: { ...(node.options as object), language } };
  const parts = Object.entries(node).map(([key, part]) => [key, spoken(part, language, depth + 1)]);
  return Object.fromEntries(parts);
}

/** A condition, or any tree of them, in the client's language; as it is where none is known. */
export const inLanguage = <T>(tree: T, language: string | undefined): T =>
  language === undefined ? tree : (spoken(tree, language, 0) as T);

/** The reading with every condition in the client's language; as it is where none is known. */
export function inClientLanguage<D extends Aliases>(
  ready: Prepared<D>,
  language: string | undefined,
): Prepared<D> {
  if (language === undefined) return ready;
  return {
    ...ready,
    condition: (c, joined) => ready.condition(inLanguage(c, language), joined),
  };
}
