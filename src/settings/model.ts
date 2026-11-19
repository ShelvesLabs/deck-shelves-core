// The settings document: its fields, classes and defaults, entity clocks, version and migrations.
import { defaultSettings, documentOf, FIELDS, readDocument } from "./document";
import type { RankedEntry, TagEntry } from "./game-lists";
import { migrate } from "./migrate";

export {
  CATEGORIES,
  detectCategories,
  mergeCategories,
  pickCategories,
  resetAll,
  resetCategories,
} from "./categories";
export { defaultSettings } from "./document";
export { BACKFILL_CLOCK, migrate, SCHEMA_VERSION } from "./migrate";
export { canonical, scalarBag, stamp } from "./stamp";
export { type FieldClass, type FieldRule, fieldsOf, TABLE } from "./table";

/** A shelf as the settings document lists it; smart shelves share these fields. */
export interface Shelf {
  /** 1 to 64 characters, unique in its list. */
  readonly id: string;
  readonly title: string;
  /** Milliseconds since the epoch, moved by every edit. */
  readonly updatedAt?: number;
}

/** A saved set of settings the user can switch to. */
export interface Profile {
  readonly id: string;
  readonly name: string;
  /** ISO 8601. */
  readonly createdAt: string;
  readonly snapshot: Readonly<Record<string, unknown>>;
  readonly trigger?: Readonly<Record<string, unknown>>;
  readonly hidden?: boolean;
  /** Applying the profile also replaces the shelves. */
  readonly linkShelves?: boolean;
  readonly updatedAt?: number;
}

export interface SettingsDocument {
  readonly schemaVersion?: number;
  readonly enabled?: boolean;
  readonly shelves?: readonly Shelf[];
  readonly smartShelves?: readonly Shelf[];
  readonly profiles?: readonly Profile[];
  readonly pinnedGames?: readonly RankedEntry[];
  readonly gameQueue?: readonly RankedEntry[];
  readonly gameTags?: readonly TagEntry[];
  readonly [field: string]: unknown;
}

export interface ParsedSettings {
  readonly document: SettingsDocument;
  /** Where the raw value did not fit the model, as dotted paths; empty when it fit. */
  readonly issues: readonly string[];
}

/** The fields the renderer declares, by name. */
export const declaredFields = (): readonly string[] => Object.keys(FIELDS);

/**
 * A raw value as a valid, migrated document. A value that is not a document gives the one held,
 * or the defaults; a document that does not fit keeps its own fields over the defaults.
 */
export function parseSettings(raw: unknown, held?: SettingsDocument): ParsedSettings {
  const doc = documentOf(raw);
  if (!doc) return { document: held ?? migrate(defaultSettings()), issues: [""] };
  const issues: string[] = [];
  return { document: migrate(readDocument(doc, issues)), issues };
}
