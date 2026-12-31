// Whether a shelf's result rests on an answer kept for a time: a recipe's, held for the shelf's
// interval, or a random order's draw, held for its hours. Such a result is reused only while each
// answer it rests on is still the one kept and still within its time.
import type { AnswerKey, RecipeAnswers } from "./answers";
import { holdOf, type RandomDraws } from "./draws";
import { type CanonicalShelf, requestParts } from "./canonical";
import { isRecord, type Stored } from "../settings/values";

const MAX_DEPTH = 8;

/** The recipes whose answer follows data that changes from one minute to the next: it is never
 *  kept, and a result resting on it holds for as long as nothing it reads changes. */
export const FOLLOWING_RECIPES: ReadonlySet<string> = new Set(["friends_playing"]);

const sortKeys = (sort: unknown): unknown[] => (Array.isArray(sort) ? sort : [sort]);

const keptMode = (node: Stored) =>
  [node.mode, ...(node.compositeModes ?? [])].some(
    (mode) => typeof mode !== "string" || !FOLLOWING_RECIPES.has(mode),
  );

const timedNode = (node: Stored, randomHeld: boolean) =>
  (node.type === "smart" && keptMode(node)) ||
  (randomHeld && sortKeys(node.sort).includes("random"));

function names(value: unknown, randomHeld: boolean, depth: number): boolean {
  if (depth > MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.some((item) => names(item, randomHeld, depth + 1));
  if (!isRecord(value)) return false;
  if (timedNode(value, randomHeld)) return true;
  return Object.values(value).some((child) => names(child, randomHeld, depth + 1));
}

/** An answer a result rests on: when it was given, and until when it holds. */
export type HeldAnswer =
  | {
      readonly kind: "answer";
      readonly key: AnswerKey;
      readonly at: number;
      readonly until: number;
    }
  | {
      readonly kind: "draw";
      readonly shelfId: string;
      readonly at: number;
      readonly until: number;
    };

/** Where the held answers are kept, and the time now. */
export interface Keepers {
  readonly answers?: RecipeAnswers;
  readonly draws?: RandomDraws;
  readonly now: number;
}

const keptAt = (held: HeldAnswer, k: Keepers) =>
  held.kind === "answer" ? k.answers?.keptAt(held.key) : k.draws?.keptAt(held.shelfId);

/** Whether every answer a result rests on is still the one kept, and still holds. */
export function stillHeld(held: readonly HeldAnswer[] | undefined, k: Keepers): boolean {
  return held?.every((h) => k.now < h.until && keptAt(h, k) === h.at) === true;
}

/** True for a shelf with a recipe whose answer is kept, or with a random order whose draw holds for
 *  some hours. */
export function restsOnHeldAnswers(shelf: CanonicalShelf): boolean {
  const { shelf: fields, source } = requestParts(shelf);
  return names({ ...fields, source }, holdOf(fields.randomHoldHours) > 0, 0);
}
