// The settings files the user exports and imports: the full export of the chosen categories, the
// shelves and smart shelves files, the portable bundle and the bundle through another plugin's
// handler. Every import takes the import safety snapshot before its save.
import {
  CATEGORIES,
  detectCategories,
  mergeCategories,
  pickCategories,
  type SettingsDocument,
} from "../settings/model";
import { SCHEMA_VERSION } from "../settings/model";

/** What one of the panel's import and export buttons covers: everything, or one list. */
export type FileScope = "all" | "shelves" | "smart";

/** The categories a scope covers; the two lists are categories of their own. */
export const scopeCategories = (scope: FileScope): readonly string[] =>
  scope === "all" ? CATEGORIES : [scope];

/** The names the panel's exports take, which an import tries when the file it names is missing. */
export const EXPORT_FILES = [
  "deck-shelves.json",
  "deck-shelves-shelves.json",
  "deck-shelves-smart-shelves.json",
] as const;

/** What a file to import holds for a scope, and its categories when it holds something. */
export type ImportRead =
  | { readonly kind: "found"; readonly categories: readonly string[] }
  | { readonly kind: "missing" | "invalid" | "empty" };

export const BUNDLE_CONCEPTS = [
  "shelves",
  "smartShelves",
  "savedFilters",
  "savedSmartFilters",
] as const;
export type BundleConcept = (typeof BUNDLE_CONCEPTS)[number];

const SMART_FIELDS = ["smartShelvesEnabled", "smartShelvesAtBottom", "smartSurpriseMe"] as const;

export interface Bundle {
  readonly deckShelvesSnapshot: number;
  readonly state: Partial<Record<BundleConcept, unknown[]>>;
}

/** A handler another plugin registered: it turns a bundle into its own file and back. */
export interface FileHandler {
  export?(bundle: string): Promise<unknown> | unknown;
  import?(file: string): Promise<unknown> | unknown;
}

export interface SettingsFilesOptions {
  readonly current: () => SettingsDocument | undefined;
  readonly save: (doc: SettingsDocument) => Promise<boolean>;
  readonly snapshot: (kind: "import") => Promise<void>;
  readonly writeJson: (path: string, content: string) => Promise<boolean>;
  readonly readJson: (path: string) => Promise<string | undefined>;
  readonly now: () => number;
  readonly pluginVersion?: string;
}

type Doc = Record<string, unknown>;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function buildBundle(doc: SettingsDocument, include?: readonly BundleConcept[]): Bundle {
  const concepts = include?.length ? include : BUNDLE_CONCEPTS;
  const state: Bundle["state"] = {};
  for (const concept of concepts) {
    const list = doc[concept];
    if (Array.isArray(list)) state[concept] = [...list];
  }
  return { deckShelvesSnapshot: 1, state };
}

function bundleList(raw: unknown, concept: BundleConcept): unknown[] | undefined {
  const inState = isRecord(raw) && isRecord(raw.state) ? raw.state[concept] : undefined;
  if (Array.isArray(inState)) return inState;
  const bare = isRecord(raw) ? raw[concept] : undefined;
  return Array.isArray(bare) ? bare : undefined;
}

// An entity is new when its id, else its name, else its whole content, is new.
function keyOf(item: unknown): string {
  if (isRecord(item) && item.id != null) return `id:${String(item.id)}`;
  if (isRecord(item) && item.name != null) return `name:${String(item.name)}`;
  return `json:${JSON.stringify(item)}`;
}

export function applyBundle(
  doc: SettingsDocument,
  raw: unknown,
  mode: "merge" | "replace" = "merge",
): Doc {
  const next: Doc = { ...doc };
  for (const concept of BUNDLE_CONCEPTS) {
    const incoming = bundleList(raw, concept);
    if (!incoming) continue;
    if (mode === "replace") {
      next[concept] = [...incoming];
      continue;
    }
    const current = Array.isArray(doc[concept]) ? [...(doc[concept] as unknown[])] : [];
    const seen = new Set(current.map(keyOf));
    for (const item of incoming) {
      const key = keyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      current.push(item);
    }
    next[concept] = current;
  }
  return next;
}

/** The payload of a file, unwrapped from `state` when it has one. */
export function unwrapPayload(payload: unknown): Doc {
  if (!isRecord(payload)) return {};
  return isRecord(payload.state) ? payload.state : payload;
}

const holdsList = (value: unknown) => Array.isArray(value) && value.length > 0;

function holdsScope(payload: Doc, scope: FileScope): boolean {
  if (scope === "shelves") return holdsList(payload.shelves);
  if (scope === "smart") return holdsList(payload.smartShelves);
  return Object.keys(payload).length > 0;
}

export function settingsFiles(options: SettingsFilesOptions) {
  const { current, save, snapshot, writeJson, readJson } = options;

  async function readImport(path: string, scope: FileScope): Promise<ImportRead> {
    const raw = await readJson(path);
    if (!raw) return { kind: "missing" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { kind: "invalid" };
    }
    if (!isRecord(parsed)) return { kind: "invalid" };
    const payload = unwrapPayload(parsed);
    return holdsScope(payload, scope)
      ? { kind: "found", categories: detectCategories(payload) }
      : { kind: "empty" };
  }

  async function importing(next: Doc): Promise<boolean> {
    await snapshot("import").catch(() => {});
    return save(next).then(
      () => true,
      () => false,
    );
  }

  async function parsed(path: string): Promise<unknown> {
    const raw = await readJson(path);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  return {
    /** Whether a file holds something to import for the scope, and which categories. */
    readImport,
    /** Another of the panel's export files in the same folder that holds something for the scope,
     *  for an import whose file is missing. */
    async alternativeImport(path: string, scope: FileScope): Promise<string | undefined> {
      const at = path.lastIndexOf("/");
      const folder = at < 0 ? "" : path.slice(0, at);
      const name = at < 0 ? path : path.slice(at + 1);
      for (const other of EXPORT_FILES) {
        if (other === name) continue;
        const candidate = folder ? `${folder}/${other}` : other;
        if ((await readImport(candidate, scope)).kind === "found") return candidate;
      }
      return undefined;
    },
    /** The chosen categories as `{ state }`, the shape the panel's export buttons write. */
    exportState(path: string, categories: readonly string[]): Promise<boolean> {
      const doc = current();
      return doc
        ? writeJson(path, json({ state: pickCategories(doc, categories) }))
        : Promise.resolve(false);
    },
    /** The full export of the chosen categories; nothing is written when they hold nothing. */
    exportAll(path: string, categories: readonly string[]): Promise<boolean> {
      const doc = current();
      const state = doc ? pickCategories(doc, categories) : {};
      if (Object.keys(state).length === 0) return Promise.resolve(false);
      return writeJson(
        path,
        json({
          format: "deck-shelves-settings",
          formatVersion: 1,
          appVersion: options.pluginVersion ?? "",
          schemaVersion: SCHEMA_VERSION,
          createdAt: new Date(options.now()).toISOString(),
          scope: [...categories],
          state,
        }),
      );
    },
    /** Imports the chosen categories a file holds; all of them when none are chosen. */
    async importAll(path: string, categories?: readonly string[]): Promise<boolean> {
      const doc = current();
      const raw = doc ? await parsed(path) : undefined;
      if (!doc || raw === undefined) return false;
      const payload = unwrapPayload(raw);
      const chosen = categories ?? detectCategories(payload);
      return importing(mergeCategories(doc, payload, chosen));
    },
    exportShelves(path: string): Promise<boolean> {
      const doc = current();
      return doc
        ? writeJson(path, json({ state: { shelves: doc.shelves } }))
        : Promise.resolve(false);
    },
    async importShelves(path: string): Promise<boolean> {
      const doc = current();
      const raw = doc ? await parsed(path) : undefined;
      const shelves = isRecord(raw)
        ? ((isRecord(raw.state) ? raw.state.shelves : undefined) ?? raw.shelves)
        : undefined;
      if (!doc || !Array.isArray(shelves)) return false;
      return importing({ ...doc, shelves });
    },
    exportSmartShelves(path: string): Promise<boolean> {
      const doc = current();
      if (!doc) return Promise.resolve(false);
      const state: Doc = { smartShelves: doc.smartShelves ?? [] };
      for (const field of SMART_FIELDS) state[field] = doc[field] === true;
      state.smartSurpriseMeCount = doc.smartSurpriseMeCount ?? 0;
      return writeJson(path, json({ state }));
    },
    async importSmartShelves(path: string): Promise<boolean> {
      const doc = current();
      const raw = doc ? await parsed(path) : undefined;
      if (!doc || raw === undefined) return false;
      const source = (isRecord(raw) && raw.state !== undefined ? raw.state : raw) ?? {};
      const from = isRecord(source) ? source : {};
      const next: Doc = { ...doc };
      if (Array.isArray(from.smartShelves)) next.smartShelves = from.smartShelves;
      for (const field of SMART_FIELDS)
        if (typeof from[field] === "boolean") next[field] = from[field];
      if (typeof from.smartSurpriseMeCount === "number")
        next.smartSurpriseMeCount = from.smartSurpriseMeCount;
      return importing(next);
    },
    exportBundle(path: string, include?: readonly BundleConcept[]): Promise<boolean> {
      const doc = current();
      return doc ? writeJson(path, json(buildBundle(doc, include))) : Promise.resolve(false);
    },
    async importBundle(path: string, mode: "merge" | "replace" = "merge"): Promise<boolean> {
      const doc = current();
      const raw = doc ? await parsed(path) : undefined;
      if (!doc || raw === undefined) return false;
      return importing(applyBundle(doc, raw, mode));
    },
    async exportThrough(handler: FileHandler, path: string): Promise<boolean> {
      const doc = current();
      if (!doc || !handler.export) return false;
      try {
        const out = await handler.export(JSON.stringify(buildBundle(doc)));
        return typeof out === "string" ? writeJson(path, out) : false;
      } catch {
        return false;
      }
    },
    async importThrough(
      handler: FileHandler,
      path: string,
      mode: "merge" | "replace" = "merge",
    ): Promise<boolean> {
      const doc = current();
      const raw = doc ? await readJson(path) : undefined;
      if (!doc || !raw || !handler.import) return false;
      try {
        const bundle = await handler.import(raw);
        if (typeof bundle !== "string") return false;
        return importing(applyBundle(doc, JSON.parse(bundle), mode));
      } catch {
        return false;
      }
    },
  };
}

export type SettingsFiles = ReturnType<typeof settingsFiles>;
