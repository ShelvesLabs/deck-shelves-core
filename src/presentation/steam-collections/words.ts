// The Steam collection area's words: a refusal, why a shelf gets a static collection only and a
// few games by name.
import { TYPE_TEXTS } from "../../editor/conditions";
import type { LibraryApp, SteamCollectionRefusal } from "../../ports";
import type { ChangeOutcome } from "../../steam-collections/collections";
import type { NoPair } from "../../steam-collections/dynamic";
import type { Translate } from "../texts";

const REFUSALS: Readonly<Record<SteamCollectionRefusal, string>> = {
  "unconfirmed-build": "steam_collection_unconfirmed",
  "account-changed": "steam_collection_refused_account",
  "not-offered": "steam_collection_refused_not_offered",
  "not-ready": "steam_collection_refused_not_ready",
  "not-found": "steam_collection_missing",
  clients: "steam_collection_refused_locked",
  partners: "steam_collection_refused_locked",
  "not-editable": "steam_collection_refused_locked",
  dynamic: "steam_collection_refused_dynamic",
  "bad-name": "steam_collection_refused_bad_name",
  "name-taken": "steam_collection_name_taken",
  "bad-apps": "steam_collection_refused_bad_apps",
  "bad-filter": "steam_collection_refused_not_exact",
  "not-exact": "steam_collection_refused_not_exact",
  failed: "steam_collection_refused_failed",
};

export type Refused = Extract<ChangeOutcome, { ok: false }>;

/** Why Steam left things as they were, for the dialog that asked; `name` is the name it sent. */
export function refusalText(t: Translate, refused: Refused, name = ""): string {
  if (refused.named) return t("steam_collection_refused_failed_named");
  return t(REFUSALS[refused.reason], { name });
}

const STATIC_ONLY: Readonly<Record<Exclude<NoPair["why"], "filter">, string>> = {
  smart: "steam_collection_static_only_smart",
  source: "steam_collection_static_only_source",
  unfiltered: "steam_collection_static_only_unfiltered",
  joined: "steam_collection_static_only_joined",
  hidden: "steam_collection_static_only_hidden",
  added: "steam_collection_static_only_added",
  "same-name": "steam_collection_static_only_same_name",
};

// An official filter type by the name the conditions editor gives it; a plugin's has none here.
const typeText = (type: string | undefined) =>
  type !== undefined && Object.hasOwn(TYPE_TEXTS, type) ? TYPE_TEXTS[type] : undefined;

/** Why the shelf gets a static collection and no dynamic one, in one sentence. */
export function staticOnlyText(t: Translate, reason: NoPair): string {
  if (reason.why !== "filter") return t(STATIC_ONLY[reason.why]);
  const text = typeText(reason.type);
  if (!text) return t("steam_collection_static_only_field");
  return t("steam_collection_static_only_filter", { type: t(text) });
}

const SHOWN_NAMES = 3;

/** How many games, then the first names: "5 · Hades, Celeste, Tunic +2". */
export function gamesText(ids: readonly number[], apps: ReadonlyMap<number, LibraryApp>): string {
  const names = ids.slice(0, SHOWN_NAMES).map((id) => apps.get(id)?.name ?? String(id));
  const more = ids.length > SHOWN_NAMES ? ` +${ids.length - SHOWN_NAMES}` : "";
  return ids.length > 0 ? `${ids.length} · ${names.join(", ")}${more}` : "0";
}
