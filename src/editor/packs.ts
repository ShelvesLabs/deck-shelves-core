// The packs the assistant offers, each adding template shelves and smart shelves and, for some,
// turning on a look, all in one save that a record lets the user undo.
import type { SettingsDocument } from "../settings/model";
import {
  coveredTemplates,
  DEFAULT_TEMPLATES,
  type ShelfTemplate,
  shelfDraftOf,
  smartDraftOf,
  templateById,
} from "./templates";

type Doc = Record<string, unknown>;

export type PackGroup = "quick" | "pack" | "device";

export interface Pack {
  readonly id: string;
  readonly group: PackGroup;
  readonly templates: readonly string[];
  readonly recipes: readonly string[];
  readonly settings?: Readonly<Doc>;
}

const LIVING_ROOM: Doc = {
  shelfHeroBackground: true,
  globalHeroEnabled: true,
  globalFullPageShelf: true,
  globalHighlightFirst: true,
  globalEnableLogo: true,
};

export const PACKS: readonly Pack[] = [
  {
    id: "essential",
    group: "quick",
    templates: DEFAULT_TEMPLATES.map((t) => t.id),
    recipes: [],
  },
  {
    id: "steam_and_nonsteam",
    group: "quick",
    templates: ["recent", "installed", "non_steam", "favorites"],
    recipes: [],
  },
  {
    id: "backlog_rescue",
    group: "pack",
    templates: ["never_played"],
    recipes: ["backlog_rescue", "best_unplayed"],
  },
  {
    id: "portable_deck",
    group: "pack",
    templates: ["installed", "deck_verified"],
    recipes: ["short_battery", "travel_mode", "quick_play"],
  },
  {
    id: "rediscover",
    group: "pack",
    templates: ["most_played"],
    recipes: ["rediscover", "forgotten_gems", "hidden_gems"],
  },
  {
    id: "living_room",
    group: "pack",
    templates: ["favorites", "recent"],
    recipes: ["long_session", "deck_picks"],
    settings: LIVING_ROOM,
  },
  {
    id: "frame",
    group: "device",
    templates: ["vr_games", "vr_only", "recent", "favorites"],
    recipes: ["quick_play", "short_battery"],
  },
  {
    id: "machine",
    group: "device",
    templates: ["favorites", "recent", "most_played"],
    recipes: ["long_session", "deck_picks"],
    settings: LIVING_ROOM,
  },
  { id: "stream", group: "device", templates: ["steam_cloud", "recent"], recipes: ["quick_play"] },
];

export const packById = (id: string) => PACKS.find((p) => p.id === id);

export interface PackPreview {
  readonly shelves: readonly {
    readonly templateId: string;
    readonly title: string;
    readonly already: boolean;
  }[];
  readonly recipes: readonly { readonly recipe: string; readonly already: boolean }[];
  readonly settings: readonly {
    readonly key: string;
    readonly from: unknown;
    readonly to: unknown;
  }[];
}

const shelvesOf = (doc: Doc) => (Array.isArray(doc.shelves) ? (doc.shelves as Doc[]) : []);
const smartOf = (doc: Doc) => (Array.isArray(doc.smartShelves) ? (doc.smartShelves as Doc[]) : []);

export function previewPack(doc: Doc, pack: Pack): PackPreview {
  const covered = new Set(coveredTemplates(shelvesOf(doc), []));
  const used = new Set(smartOf(doc).map((s) => String(s.mode)));
  const settings = Object.entries(pack.settings ?? {})
    .filter(([key, to]) => doc[key] !== to)
    .map(([key, to]) => ({ key, from: doc[key], to }));
  if (pack.recipes.length && doc.smartShelvesEnabled !== true)
    settings.push({ key: "smartShelvesEnabled", from: doc.smartShelvesEnabled, to: true });
  return {
    shelves: pack.templates.map((id) => ({
      templateId: id,
      title: templateById(id)?.title ?? id,
      already: covered.has(id),
    })),
    recipes: pack.recipes.map((recipe) => ({ recipe, already: used.has(recipe) })),
    settings,
  };
}

/** The titles the new shelves take, in the user's language. */
export interface PackTitles {
  template(tpl: ShelfTemplate): string;
  recipe(recipe: string): string;
}

export interface PackRecord {
  readonly packId: string;
  readonly at: number;
  readonly addedShelfIds: readonly string[];
  readonly addedSmartIds: readonly string[];
  readonly prevSettings: Readonly<Doc>;
}

function draftsOf(preview: PackPreview, titles: PackTitles, random: () => number): Doc[] {
  const drafts: Doc[] = [];
  for (const entry of preview.shelves) {
    const tpl = templateById(entry.templateId);
    if (entry.already || !tpl) continue;
    drafts.push(shelfDraftOf(titles.template(tpl), tpl.source, random, tpl.sort));
  }
  return drafts;
}

export function applyPack(
  doc: Doc,
  pack: Pack,
  titles: PackTitles,
  random: () => number,
  now: number,
): Doc {
  const preview = previewPack(doc, pack);
  const next: Doc = { ...doc, enabled: true };
  const prevSettings: Doc = doc.enabled ? {} : { enabled: false };
  for (const change of preview.settings) {
    prevSettings[change.key] = change.from;
    next[change.key] = change.to;
  }
  // The new shelves go on top, in the order the review showed them.
  const drafts = draftsOf(preview, titles, random);
  const shelves = [...drafts, ...shelvesOf(doc)];
  const addedShelfIds = drafts.map((shelf) => String(shelf.id));
  const added = preview.recipes
    .filter((r) => !r.already)
    .map((r) => smartDraftOf(r.recipe, titles.recipe(r.recipe), random));
  const record: PackRecord = {
    packId: pack.id,
    at: now,
    addedShelfIds,
    addedSmartIds: added.map((s) => String(s.id)),
    prevSettings,
  };
  return {
    ...next,
    shelves,
    ...(added.length ? { smartShelves: [...smartOf(doc), ...added] } : {}),
    lastSetupApply: record,
  };
}

export function undoPack(doc: Doc, record: PackRecord): Doc {
  const shelves = new Set(record.addedShelfIds);
  const smart = new Set(record.addedSmartIds);
  const next: Doc = {
    ...doc,
    shelves: shelvesOf(doc).filter((s) => !shelves.has(String(s.id))),
    smartShelves: smartOf(doc).filter((s) => !smart.has(String(s.id))),
  };
  for (const [key, value] of Object.entries(record.prevSettings ?? {})) next[key] = value;
  delete next.lastSetupApply;
  return next;
}

/** Essential with no shelf; the packs whose templates or recipes a suggestion names. */
export function recommendedPacks(
  hints: readonly { readonly templateId?: string; readonly smartMode?: string }[],
  hasShelves: boolean,
): string[] {
  const out = new Set<string>();
  if (!hasShelves) out.add("essential");
  for (const hint of hints) {
    const id = hint.templateId ?? hint.smartMode ?? "";
    if (["never_played", "best_unplayed", "backlog_rescue", "not_started"].includes(id))
      out.add("backlog_rescue");
    if (["deck_verified", "deck_playable", "short_battery", "travel_mode"].includes(id))
      out.add("portable_deck");
    if (["rediscover", "forgotten", "forgotten_gems", "hidden_gems", "most_played"].includes(id))
      out.add("rediscover");
  }
  return [...out];
}

/** The plugin on and the default templates' shelves first, without their sorts. */
export function withDefaultShelves(
  doc: Doc,
  title: (tpl: ShelfTemplate) => string,
  random: () => number,
): Doc {
  let shelves = shelvesOf(doc);
  for (const tpl of DEFAULT_TEMPLATES)
    shelves = [shelfDraftOf(title(tpl), tpl.source, random), ...shelves];
  return { ...doc, enabled: true, shelves };
}

export interface PackStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

/** The pack commands over the store; each one save. */
export function packCommands(store: PackStore, random: () => number, now: () => number) {
  const save = (next: Doc) => store.save(next as SettingsDocument);
  return {
    async apply(id: string, titles: PackTitles): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      const pack = packById(id);
      if (!doc || !pack) return false;
      return save(applyPack(doc, pack, titles, random, now()));
    },
    async undo(): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      const record = doc?.lastSetupApply as PackRecord | undefined;
      if (!doc || !record) return false;
      return save(undoPack(doc, record));
    },
    async addDefaults(title: (tpl: ShelfTemplate) => string): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      return doc ? save(withDefaultShelves(doc, title, random)) : false;
    },
    /** Saves `field` true once; nothing when it already is. */
    async markSeen(field: "setupWizardSeen" | "showcaseSeen"): Promise<boolean> {
      const doc = store.current() as Doc | undefined;
      return !doc || doc[field] === true ? false : save({ ...doc, [field]: true });
    },
  };
}

export type PackCommands = ReturnType<typeof packCommands>;
