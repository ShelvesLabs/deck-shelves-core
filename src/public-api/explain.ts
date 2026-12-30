// Why a game is or is not on a shelf: the shelf resolved once, as a row would, with the resolver's
// explanation of that game, told in the public shape.
import type {
  ShelfExplanationCheck,
  ShelfExplanationStage,
  ShelfExplanationStageKind,
  ShelfGameExplanation,
} from "@deck-shelves/api";
import { type Explanation, type ExplainStep, explain, type TruthNode } from "@santojon/resolver";
import type { SettingsDocument } from "../settings/model";
import type { Stored } from "../settings/values";
import { type CanonicalShelf, canonicalShelves } from "../shelves/canonical";
import { type ShelfResolver, unlessAborted } from "../shelves/resolve";

export interface ExplanationsOptions {
  readonly document: () => SettingsDocument;
  readonly shelves: Pick<ShelfResolver, "resolve">;
  /** The game whose card holds the focus, for a source that reads it. */
  readonly focusedAppid?: () => number | null;
}

/** Why a game is or is not on a shelf, or null for a shelf the settings lack. */
export type ShelfExplain = (
  shelfId: string,
  appid: number,
  signal?: AbortSignal,
) => Promise<ShelfGameExplanation | null>;

const STAGES: Readonly<Record<ExplainStep["step"], ShelfExplanationStageKind>> = {
  given: "source",
  membership: "source",
  hidden: "hidden",
  hiddenList: "hidden",
  childFilter: "condition",
  condition: "condition",
  joinedFilter: "condition",
  dedupe: "dedupe",
  nameDedupe: "dedupe",
  ownLimit: "limit",
  limit: "limit",
  cut: "limit",
  join: "join",
  pinned: "pinned",
};

// A stage reads at most this many conditions out; a deep tree tells its first ones.
const MOST_CHECKS = 20;

function checksOf(node: TruthNode): ShelfExplanationCheck[] {
  if (node.kind === "field")
    return [{ field: node.field, operator: node.operator, answer: node.truth }];
  if (node.kind === "filter") return [{ filter: node.type, answer: node.truth }];
  if (node.kind === "group") return node.members.flatMap(checksOf);
  if (node.kind === "requirements") return [...node.required, ...node.excluded].flatMap(checksOf);
  return [];
}

function stageOf(part: ExplainStep): ShelfExplanationStage {
  const checks = part.tree ? checksOf(part.tree).slice(0, MOST_CHECKS) : [];
  return { stage: STAGES[part.step], kept: part.kept, ...(checks.length ? { checks } : {}) };
}

function told(shelfId: string, why: Explanation): ShelfGameExplanation {
  return {
    shelfId,
    appid: Number(why.item),
    included: why.included,
    ...(why.position === undefined ? {} : { position: why.position }),
    stages: why.steps.map(stageOf),
  };
}

// The shelf first when both lists hold the id, as the result read takes it.
function shelfOf(doc: SettingsDocument, id: string): CanonicalShelf | undefined {
  const of = (kind: "shelf" | "smart") =>
    canonicalShelves(doc as Stored, kind).find((s) => String(s.id) === id);
  return of("shelf") ?? of("smart");
}

async function explained(
  o: ExplanationsOptions,
  doc: SettingsDocument,
  shelf: CanonicalShelf,
  appid: number,
  signal?: AbortSignal,
): Promise<Explanation | undefined> {
  let why: Explanation | undefined;
  await o.shelves
    .resolve(shelf, {
      signal,
      kept: true,
      globalDedupe: doc.globalDedupeByName === true,
      focusedAppid: o.focusedAppid?.() ?? null,
      inspect: (request, snapshot) => {
        why = explain(request, snapshot, appid) as Explanation;
      },
    })
    .catch(unlessAborted(signal));
  return signal?.aborted ? undefined : why;
}

export function shelfExplanations(o: ExplanationsOptions): ShelfExplain {
  return async (shelfId, appid, signal) => {
    const doc = o.document();
    const shelf = doc ? shelfOf(doc, String(shelfId)) : undefined;
    const why = shelf && (await explained(o, doc, shelf, appid, signal));
    return why ? told(String(shelfId), why) : null;
  };
}
