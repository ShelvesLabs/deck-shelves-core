// Fitting a read package to this account: each item read as the model reads an entity, under a
// new id; collections kept by id only; what this place lacks reported, never matched by name.
import { newAlertId } from "../alerts/commands";
import { isOnlineType } from "../editor/conditions";
import { newShelfId } from "../editor/templates";
import { parseSettings } from "../settings/model";
import { isOnlineSource } from "../settings/sources";
import { newFilterId } from "../shelves/saved-filters";
import { SHARE_KINDS, type ShareKind, type SharePackage, targetChoice } from "./package";
import { collectionsOf, type Ref, refsOf } from "./refs";

type Doc = Record<string, unknown>;

/** What the receiving place gives a package. */
export interface ShareHere {
  /** The library's collections; none when the place lists none. */
  readonly collections?: readonly { readonly id: string }[];
  /** Whether a provider here holds a source, recipe, filter type or field. */
  holds(ref: Ref): boolean;
  readonly online: boolean;
  readonly random: () => number;
  /** A report line in the user's language. */
  words(key: string, values?: Record<string, string>): string;
}

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const SHELF_KINDS = new Set<ShareKind>(["shelves", "smartShelves"]);

const NEW_ID: Readonly<Record<ShareKind, (random: () => number) => string>> = {
  shelves: newShelfId,
  smartShelves: newShelfId,
  savedFilters: (random) => newFilterId("savedFilters", random),
  savedSmartFilters: (random) => newFilterId("savedSmartFilters", random),
  alerts: newAlertId,
};

function readItem(kind: ShareKind, raw: unknown, schemaVersion: number): Doc | undefined {
  const list = parseSettings({ schemaVersion, [kind]: [raw] }).document[kind];
  return Array.isArray(list) && isRecord(list[0]) ? list[0] : undefined;
}

function missingCollections(item: Doc, here: ShareHere): string[] {
  const listed = new Set(here.collections?.map((c) => c.id));
  return collectionsOf(item).filter((id) => !listed.has(id));
}

const needsOnline = (item: Doc, refs: readonly Ref[]) =>
  isOnlineSource(item.source) || refs.some((r) => r.kind === "filter" && isOnlineType(r.id));

function linesOf(
  share: SharePackage,
  kind: ShareKind,
  item: Doc,
  here: ShareHere,
  missing: string[],
) {
  const { words } = here;
  const refs = refsOf(kind, item);
  const left = share.leftOut[String(item.id)] ?? [];
  return [
    ...left.map((why) => words(`share_left_${why}`)),
    ...missing.map((id) => words("share_needs_collection", { name: share.collections[id] || id })),
    ...refs
      .filter((ref) => !here.holds(ref))
      .map((ref) => words("share_needs_provider", { name: share.providers[ref.id] || ref.id })),
    ...(!here.online && needsOnline(item, refs) ? [words("share_needs_online")] : []),
  ];
}

interface Fitted {
  readonly state: Partial<Record<ShareKind, Doc[]>>;
  readonly items: Record<string, string[]>;
  readonly collections: Record<string, string[]>;
  readonly enable: string[];
  /** The new id of each item, by its kind and the sender's id. */
  readonly ids: Map<string, string>;
  unread: number;
  /** Alerts whose target the package does not bring. */
  alone: number;
}

// A shelf lacking a collection comes disabled.
function placed(kind: ShareKind, item: Doc, id: string, missing: readonly string[]) {
  const off = missing.length > 0 && SHELF_KINDS.has(kind) && item.enabled !== false;
  return { entity: off ? { ...item, id, enabled: false } : { ...item, id }, off };
}

function reported(out: Fitted, id: string, lines: string[], missing: string[], off: boolean) {
  if (lines.length) out.items[id] = lines;
  if (missing.length) out.collections[id] = missing;
  if (off) out.enable.push(id);
}

// An alert follows its target's new id and comes disabled; one without its target stays out.
function placedAlert(item: Doc, id: string, out: Fitted): Doc | undefined {
  const choice = targetChoice("alerts", item);
  const target = choice && out.ids.get(`${choice.kind}:${choice.id}`);
  if (!target) {
    out.alone += 1;
    return undefined;
  }
  return { ...item, id, enabled: false, target: { ...(item.target as Doc), id: target } };
}

function fitAlert(item: Doc, here: ShareHere, out: Fitted) {
  const entity = placedAlert(item, NEW_ID.alerts(here.random), out);
  if (entity) out.state.alerts = [...(out.state.alerts ?? []), entity];
}

function fitItem(share: SharePackage, kind: ShareKind, item: Doc, here: ShareHere, out: Fitted) {
  if (kind === "alerts") return fitAlert(item, here, out);
  const missing = here.collections ? missingCollections(item, here) : collectionsOf(item);
  const id = NEW_ID[kind](here.random);
  out.ids.set(`${kind}:${String(item.id)}`, id);
  const { entity, off } = placed(kind, item, id, missing);
  out.state[kind] = [...(out.state[kind] ?? []), entity];
  reported(out, id, linesOf(share, kind, item, here, missing), missing, off);
}

function fitKind(share: SharePackage, kind: ShareKind, here: ShareHere, out: Fitted) {
  const raw = Array.isArray(share.items[kind]) ? (share.items[kind] as unknown[]) : [];
  for (const entry of raw) {
    const item = readItem(kind, entry, share.schemaVersion);
    if (item) fitItem(share, kind, item, here, out);
    else out.unread += 1;
  }
}

/** The snapshot a package gives this account, with its report: lines per item under its new id,
 *  the collections each item lacks, and the shelves disabled for lack of one. */
export function fitShare(share: SharePackage, here: ShareHere): Doc {
  const out: Fitted = {
    state: {},
    items: {},
    collections: {},
    enable: [],
    ids: new Map(),
    unread: 0,
    alone: 0,
  };
  for (const kind of SHARE_KINDS) fitKind(share, kind, here, out);
  const file = [
    ...(out.unread ? [here.words("share_unreadable", { count: String(out.unread) })] : []),
    ...(out.alone ? [here.words("share_alert_alone", { count: String(out.alone) })] : []),
  ];
  return {
    deckShelvesSnapshot: 1,
    state: out.state,
    report: {
      file,
      items: out.items,
      collections: out.collections,
      collectionNames: share.collections,
      enable: out.enable,
    },
  };
}
