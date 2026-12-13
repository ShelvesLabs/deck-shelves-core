// The share package: the chosen items as the document stores them, without what a share never
// carries, and the names of the collections and plugins they read.
import { TARGET_LISTS, type TargetKind } from "../alerts/targets";
import { gameListCount, type LeftOut, shareable } from "./left-out";
import { collectionsOf, type Ref, refsOf } from "./refs";

export const SHARE_KINDS = [
  "shelves",
  "smartShelves",
  "savedFilters",
  "savedSmartFilters",
  "alerts",
] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

type Doc = Record<string, unknown>;

export interface SharePackage {
  readonly deckShelvesShare: 1;
  readonly schemaVersion: number;
  readonly pluginVersion: string;
  readonly items: Partial<Record<ShareKind, Doc[]>>;
  readonly collections: Record<string, string>;
  readonly providers: Record<string, string>;
  readonly leftOut: Record<string, LeftOut[]>;
}

/** One item to share, by its list and id. */
export interface ShareChoice {
  readonly kind: ShareKind;
  readonly id: string;
}

/** How the sender's place names what the items read. */
export interface ShareNames {
  /** A collection's name; none when the library does not list it. */
  collection(id: string): string | undefined;
  /** A plugin provider's display name; none for the core's and for one nobody holds. */
  provider(ref: Ref): string | undefined;
}

/** What the share dialog shows of one item. */
export interface ShareDraftItem extends ShareChoice {
  readonly title: string;
  readonly leftOut: readonly LeftOut[];
  /** The games its game lists name. */
  readonly games: number;
  /** For an alert, the item it follows, which goes with it. */
  readonly target?: ShareChoice;
}

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const titleOf = (item: Doc): string => String(item.title ?? item.name ?? "").trim();

const listOf = (doc: Doc, kind: ShareKind): Doc[] =>
  Array.isArray(doc[kind]) ? (doc[kind] as unknown[]).filter(isRecord) : [];

const entitiesIn = (doc: Doc): [ShareKind, Doc][] =>
  SHARE_KINDS.flatMap((kind) => listOf(doc, kind).map((e) => [kind, e] as [ShareKind, Doc]));

/** The item an alert follows, as a choice; none for another item. */
export function targetChoice(kind: ShareKind, entity: Doc): ShareChoice | undefined {
  const target = isRecord(entity.target) ? entity.target : undefined;
  const list = target && TARGET_LISTS[target.kind as TargetKind];
  return kind === "alerts" && list ? { kind: list as ShareKind, id: String(target.id) } : undefined;
}

// The chosen items, with the item each chosen alert follows.
function withTargets(doc: Doc, chosen: readonly ShareChoice[]): ShareChoice[] {
  const alerts = new Set(chosen.filter((c) => c.kind === "alerts").map((c) => c.id));
  const targets = listOf(doc, "alerts")
    .filter((a) => alerts.has(String(a.id)))
    .flatMap((a) => targetChoice("alerts", a) ?? []);
  return [...chosen, ...targets];
}

/** The chosen entities of a document, with the items the chosen alerts follow, in the order of
 *  the lists, each list in its own order. */
export function chosenEntities(doc: Doc, chosen: readonly ShareChoice[]): [ShareKind, Doc][] {
  const wanted = new Set(withTargets(doc, chosen).map((c) => `${c.kind}:${c.id}`));
  return SHARE_KINDS.flatMap((kind) =>
    listOf(doc, kind)
      .filter((e) => wanted.has(`${kind}:${String(e.id)}`))
      .map((e) => [kind, e] as [ShareKind, Doc]),
  );
}

/** Every item a document holds, or the chosen ones, as the share dialog lists them. */
export function shareDraft(doc: Doc, gameLists: boolean, chosen?: readonly ShareChoice[]) {
  const entities = chosen ? chosenEntities(doc, chosen) : entitiesIn(doc);
  return entities.map(
    ([kind, entity]): ShareDraftItem => ({
      kind,
      id: String(entity.id),
      title: titleOf(entity),
      leftOut: shareable(entity, gameLists).leftOut,
      games: gameListCount(entity),
      ...(kind === "alerts" ? { target: targetChoice(kind, entity) } : {}),
    }),
  );
}

/** The chosen items as the portable bundle the export handler takes. */
export function shareBundle(doc: Doc, chosen: readonly ShareChoice[], gameLists: boolean): Doc {
  const state: Doc = {};
  for (const [kind, entity] of chosenEntities(doc, chosen))
    state[kind] = [...((state[kind] as Doc[] | undefined) ?? []), entity];
  return { deckShelvesSnapshot: 1, state, options: { gameLists } };
}

function collectionNames(items: readonly [ShareKind, Doc][], names: ShareNames) {
  const collections: Record<string, string> = {};
  for (const id of items.flatMap(([, item]) => collectionsOf(item)))
    collections[id] = names.collection(id) ?? "";
  return collections;
}

function providerNames(items: readonly [ShareKind, Doc][], names: ShareNames) {
  const providers: Record<string, string> = {};
  for (const ref of items.flatMap(([kind, item]) => refsOf(kind, item))) {
    const name = names.provider(ref);
    if (name) providers[ref.id] = name;
  }
  return providers;
}

function packed(state: Doc, gameLists: boolean) {
  const items: Partial<Record<ShareKind, Doc[]>> = {};
  const leftOut: Record<string, LeftOut[]> = {};
  const kept: [ShareKind, Doc][] = [];
  for (const [kind, entity] of entitiesIn(state)) {
    const { item, leftOut: out } = shareable(entity, gameLists);
    items[kind] = [...(items[kind] ?? []), item];
    if (out.length) leftOut[String(item.id)] = out;
    kept.push([kind, item]);
  }
  return { items, leftOut, kept };
}

/** The package of a bundle's items, game lists kept unless its options leave them out. */
export function sharePackage(
  bundle: unknown,
  o: { readonly schemaVersion: number; readonly pluginVersion: string; readonly names: ShareNames },
): SharePackage {
  const raw = isRecord(bundle) ? bundle : {};
  const gameLists = !(isRecord(raw.options) && raw.options.gameLists === false);
  const { items, leftOut, kept } = packed(isRecord(raw.state) ? raw.state : {}, gameLists);
  return {
    deckShelvesShare: 1,
    schemaVersion: o.schemaVersion,
    pluginVersion: o.pluginVersion,
    items,
    collections: collectionNames(kept, o.names),
    providers: providerNames(kept, o.names),
    leftOut,
  };
}
