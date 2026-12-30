// The Recommended source: every recommendation provider's games joined, the highest score first,
// without the ones put off, with why each is there for the cards, the menu and the hero.
import type {
  DeckShelvesPublicAPI,
  RecommendationEntry,
  RecommendationProviderDescriptor,
} from "@deck-shelves/api";
import { RECOMMENDED_SOURCE } from "../registry/official";
import type { Entry, Registry } from "../registry/registry";
import type { Snoozes } from "./snoozes";

export { RECOMMENDED_SOURCE };

/** Why a game is on the Recommended source, as its provider said. */
export interface Recommendation {
  readonly appId: number;
  readonly providerId: string;
  /** The provider's display name. */
  readonly from: string;
  readonly score: number;
  readonly reason?: string;
  readonly provenance?: string;
  readonly confidence?: "observed" | "estimated";
}

export interface Recommended {
  /** Up to `limit` app ids. */
  resolve(limit: number, signal?: AbortSignal): Promise<number[]>;
  /** Why the game was in an answer; none for a game none held. */
  why(appId: number): Recommendation | undefined;
  /** Hears the providers or the put off games change; returns its cancel. */
  subscribe(listener: () => void): () => void;
}

export interface RecommendedOptions {
  readonly registry: Registry;
  readonly snoozes: Snoozes;
  /** Whether the user left on the integration behind an owner. */
  readonly on: (owner: string) => boolean;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

const confidenceOf = (value: unknown) =>
  value === "observed" || value === "estimated" ? value : undefined;

function recommendationOf(
  e: RecommendationEntry,
  d: RecommendationProviderDescriptor,
): Recommendation | undefined {
  if (!Number.isInteger(e?.appid) || e.appid <= 0) return undefined;
  return {
    appId: e.appid,
    providerId: d.id,
    from: text(d.displayName) ?? d.id,
    score: Number.isFinite(e.score) ? Number(e.score) : 0,
    reason: text(e.reason),
    provenance: text(e.provenance),
    confidence: confidenceOf(e.confidence),
  };
}

async function askOne(
  entry: Entry<RecommendationProviderDescriptor>,
  limit: number,
  signal?: AbortSignal,
): Promise<Recommendation[]> {
  try {
    const found = await entry.descriptor.resolve(limit, signal);
    return (Array.isArray(found) ? found : []).flatMap(
      (e) => recommendationOf(e, entry.descriptor) ?? [],
    );
  } catch {
    return [];
  }
}

// One entry a game: the highest score, the first provider's on a tie.
function joined(lists: readonly Recommendation[][]): Recommendation[] {
  const best = new Map<number, Recommendation>();
  for (const r of lists.flat()) {
    const held = best.get(r.appId);
    if (!held || r.score > held.score) best.set(r.appId, r);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

export function recommended(o: RecommendedOptions): Recommended {
  // Every shelf on the source reads `why`, each with its own limit.
  const last = new Map<number, Recommendation>();
  const providers = () =>
    o.registry
      .list<RecommendationProviderDescriptor>("recommendationProvider")
      .flatMap(
        (d) =>
          o.registry.find<RecommendationProviderDescriptor>("recommendationProvider", d.id) ?? [],
      )
      .filter((entry) => o.on(entry.owner));
  return {
    async resolve(limit, signal) {
      await o.snoozes.ready;
      const lists = await Promise.all(providers().map((entry) => askOne(entry, limit, signal)));
      const shown = joined(lists)
        .filter((r) => !o.snoozes.held(r.providerId, r.appId))
        .slice(0, Math.max(0, limit));
      for (const r of shown) last.set(r.appId, r);
      return shown.map((r) => r.appId);
    },
    why: (appId) => last.get(appId),
    subscribe(listener) {
      const stops = [
        o.snoozes.subscribe(listener),
        o.registry.subscribe((entry) => {
          if (entry.kind === "recommendationProvider") listener();
        }),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}

/** Registers the Recommended source and resolves its shelves again when what it joins changes. */
export function registerRecommended(
  api: Pick<DeckShelvesPublicAPI, "registerShelfSource">,
  source: Recommended,
  refresh: (sourceId: string) => void,
): () => void {
  api.registerShelfSource({
    id: RECOMMENDED_SOURCE,
    displayName: "Recommended",
    resolve: (limit) => source.resolve(limit),
  });
  return source.subscribe(() => refresh(RECOMMENDED_SOURCE));
}
