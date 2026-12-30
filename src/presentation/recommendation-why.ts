// Why a game is on a Recommended shelf, in the three places the user can turn it on: the focused
// card's status line, the game menu and the hero.
import type { Recommendation, Recommended } from "../recommendations/recommended";
import { RECOMMENDED_SOURCE } from "../registry/official";
import type { Stored } from "../settings/values";
import type { Translate } from "./texts";

export type WhyPlace =
  | "recommendationWhyOnCard"
  | "recommendationWhyInMenu"
  | "recommendationWhyInHero";

export const WHY_DEFAULTS: Readonly<Record<WhyPlace, boolean>> = {
  recommendationWhyOnCard: true,
  recommendationWhyInMenu: true,
  recommendationWhyInHero: false,
};

export const whyOn = (doc: Stored, place: WhyPlace): boolean =>
  typeof doc[place] === "boolean" ? doc[place] : WHY_DEFAULTS[place];

// A composite as deep as the resolver follows.
const MAX_DEPTH = 8;
const NAMED = new Set(["builtin", "external"]);

function holdsRecommended(source: unknown, depth: number): boolean {
  if (!source || typeof source !== "object" || depth > MAX_DEPTH) return false;
  const { type, sourceId, sources } = source as Stored;
  if (NAMED.has(String(type))) return sourceId === RECOMMENDED_SOURCE;
  return Array.isArray(sources) && sources.some((child) => holdsRecommended(child, depth + 1));
}

/** Whether the shelf takes games from the Recommended source, alone or in a composite. */
export const recommends = (shelf: Stored): boolean => holdsRecommended(shelf.source, 0);

/** The provider's reason, or the provider's name when it gave none. */
export const whyText = (t: Translate, r: Recommendation): string =>
  r.reason ?? t("recommended_by", { from: r.from });

/** Why each of the shelf's games is there, where the user left that place on. */
export function recommendationWhy(
  recommended: Pick<Recommended, "why">,
  doc: Stored,
  shelf: Stored,
  place: WhyPlace,
  t: Translate,
): ((appId: number) => string | undefined) | undefined {
  if (!whyOn(doc, place) || !recommends(shelf)) return undefined;
  return (appId) => {
    const r = recommended.why(appId);
    return r && whyText(t, r);
  };
}
