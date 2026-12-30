// The settings files the user exports and imports: the full export of the chosen categories, the
// shelves and smart shelves files, the portable bundle and the bundle through another plugin's
// handler. Every import takes the import safety snapshot before its save, and stops when the snapshot
// answers no.
import {
  CATEGORIES,
  detectCategories,
  mergeCategories,
  pickCategories,
  type SettingsDocument,
} from "../settings/model";
import type { Logger } from "../ports";
import { fieldsOf, migrate, SCHEMA_VERSION } from "../settings/model";
import { TARGET_LISTS, type TargetKind } from "../alerts/targets";
import { withCollection } from "../sharing/refs";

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
  "alerts",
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
  /** Takes the import safety snapshot; false when the import must not go on without it. */
  readonly snapshot: (kind: "import") => Promise<boolean>;
  readonly writeJson: (path: string, content: string) => Promise<boolean>;
  readonly readJson: (path: string) => Promise<string | undefined>;
  readonly now: () => number;
  /** The version an export names, read as it is written. */
  readonly version?: () => string;
  readonly log?: Logger;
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

/** One entity of a handler's snapshot, as its preview lists it. */
export interface PreviewItem {
  /** The list and the id, or the place in the list for an entry without an id. */
  readonly key: string;
  readonly kind: BundleConcept;
  readonly title: string;
  readonly state: "shown" | "hidden" | "off";
  /** Its title is an existing entity's of its kind; shelves and smart shelves count as one. */
  readonly sameTitle: boolean;
  /** The report's lines for it. */
  readonly notes: readonly string[];
  /** The collections it names that this library lacks, by the names the file gives them. */
  readonly needs: readonly { readonly id: string; readonly name: string }[];
  /** For an alert, the key of the item it follows: off, the alert is off too. */
  readonly follows?: string;
}

/** A handler's snapshot before anything of it is created. */
export interface SnapshotPreview {
  /** The report's lines for the whole file. */
  readonly notes: readonly string[];
  readonly items: readonly PreviewItem[];
  readonly snapshot: Doc;
}

/** Per item, the collection picked in place of each one it lacks. */
export type CollectionPicks = Readonly<Record<string, Readonly<Record<string, string>>>>;

// A report line is a text in the user's language; anything else is left out.
const linesOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((line): line is string => typeof line === "string") : [];

const titleOf = (entity: Doc) => {
  const title = typeof entity.title === "string" ? entity.title : entity.name;
  return typeof title === "string" ? title.trim() : "";
};

function stateOf(entity: Doc): PreviewItem["state"] {
  if (entity.enabled === false) return "off";
  return entity.hidden === true ? "hidden" : "shown";
}

const itemKey = (concept: string, entity: Doc, at: number) =>
  `${concept}:${entity.id == null ? `#${at}` : String(entity.id)}`;

function entitiesOf(raw: Doc, concept: BundleConcept): [Doc, string][] {
  const list = bundleList(raw, concept) ?? [];
  return list.flatMap((entity, at) =>
    isRecord(entity) ? [[entity, itemKey(concept, entity, at)] as [Doc, string]] : [],
  );
}

// Shelves and smart shelves share their titles; each filter list keeps its own names.
const TITLE_GROUP: Readonly<Record<BundleConcept, readonly BundleConcept[]>> = {
  shelves: ["shelves", "smartShelves"],
  smartShelves: ["shelves", "smartShelves"],
  savedFilters: ["savedFilters"],
  savedSmartFilters: ["savedSmartFilters"],
  alerts: ["alerts"],
};

function takenTitles(doc: SettingsDocument, concept: BundleConcept): Set<string> {
  const existing = TITLE_GROUP[concept].flatMap((c) => (Array.isArray(doc[c]) ? doc[c] : []));
  return new Set(existing.filter(isRecord).map(titleOf).filter(Boolean));
}

const recordAt = (value: unknown, key: string): Doc => {
  const found = isRecord(value) ? value[key] : undefined;
  return isRecord(found) ? found : {};
};

function needsOf(report: Doc, id: string) {
  const names = recordAt(report, "collectionNames");
  return linesOf(recordAt(report, "collections")[id]).map((needed) => ({
    id: needed,
    name: typeof names[needed] === "string" && names[needed] ? String(names[needed]) : needed,
  }));
}

// The key of the item an alert follows in the same snapshot.
function followed(entity: Doc): string | undefined {
  const target = recordAt(entity, "target");
  const list = TARGET_LISTS[target.kind as TargetKind];
  return list ? `${list}:${String(target.id)}` : undefined;
}

function previewItem(
  concept: BundleConcept,
  entity: Doc,
  key: string,
  report: Doc,
  taken: Set<string>,
) {
  const id = String(entity.id);
  const notes = recordAt(report, "items")[id] ?? recordAt(report, "shelves")[id];
  return {
    key,
    kind: concept,
    title: titleOf(entity),
    state: stateOf(entity),
    sameTitle: taken.has(titleOf(entity)),
    notes: linesOf(notes),
    needs: needsOf(report, id),
    ...(concept === "alerts" ? { follows: followed(entity) } : {}),
  };
}

/** What a handler's snapshot would create, beside the document as it is. */
export function previewOf(doc: SettingsDocument, raw: unknown): SnapshotPreview | undefined {
  if (!isRecord(raw)) return undefined;
  const report = recordAt(raw, "report");
  const items = BUNDLE_CONCEPTS.flatMap((concept) => {
    const taken = takenTitles(doc, concept);
    return entitiesOf(raw, concept).map(([entity, key]) =>
      previewItem(concept, entity, key, report, taken),
    );
  });
  return { notes: linesOf(report.file), items, snapshot: raw };
}

// An entity with each picked collection in place of the one it lacked; a shelf the report
// disabled for lack of one comes on once every one is picked.
function picked(
  entity: Doc,
  item: PreviewItem,
  picks: Readonly<Record<string, string>>,
  report: Doc,
) {
  let next: Doc = entity;
  for (const [from, to] of Object.entries(picks)) next = withCollection(next, from, to) as Doc;
  const all = item.needs.every((need) => picks[need.id]);
  return all && linesOf(report.enable).includes(String(entity.id))
    ? { ...next, enabled: true }
    : next;
}

/** The snapshot with only the chosen entities, each with the collections picked for it. */
export function chosenOf(
  preview: SnapshotPreview,
  chosen: ReadonlySet<string>,
  picks: CollectionPicks = {},
): Doc {
  const report = recordAt(preview.snapshot, "report");
  const byKey = new Map(preview.items.map((item) => [item.key, item]));
  const taken = (key: string) => {
    const follows = byKey.get(key)?.follows;
    return chosen.has(key) && (follows === undefined || chosen.has(follows));
  };
  const state: Doc = {};
  for (const concept of BUNDLE_CONCEPTS)
    state[concept] = entitiesOf(preview.snapshot, concept)
      .filter(([, key]) => taken(key))
      .map(([entity, key]) => {
        const item = byKey.get(key);
        return item ? picked(entity, item, picks[key] ?? {}, report) : entity;
      });
  return { state };
}

// A handler's answer for a text, parsed; none when it fails or answers no text.
async function answerOf(handler: FileHandler, text: string): Promise<unknown> {
  try {
    const out = await handler.import?.(text);
    return typeof out === "string" ? JSON.parse(out) : undefined;
  } catch {
    return undefined;
  }
}

/** The payload of a file, unwrapped from `state` when it has one. */
export function unwrapPayload(payload: unknown): Doc {
  if (!isRecord(payload)) return {};
  return isRecord(payload.state) ? payload.state : payload;
}

const versionOf = (doc: unknown): number | undefined =>
  isRecord(doc) && typeof doc.schemaVersion === "number" ? doc.schemaVersion : undefined;

const BOOKKEEPING = new Set(fieldsOf("bookkeeping"));

// What a file of an earlier schema holds, read as its migration brings it; a file that names no
// version is taken as it is. The bookkeeping the migration fills in is not the file's: it stays
// out.
function migratedPayload(raw: unknown): Doc {
  const payload = unwrapPayload(raw);
  const version = versionOf(payload) ?? versionOf(raw);
  if (version === undefined || version >= SCHEMA_VERSION) return payload;
  const migrated = migrate({ ...payload, schemaVersion: version });
  return Object.fromEntries(
    Object.entries(migrated).filter(([field]) => field in payload || !BOOKKEEPING.has(field)),
  );
}

// The categories asked for, or every one the file holds.
const chosenIn = (payload: Doc, categories?: readonly string[]) =>
  categories ?? detectCategories(payload);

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
    // Without a restore point the import changes nothing.
    if (!(await snapshot("import").catch(() => false))) return false;
    const done = await save(next).then(
      () => true,
      () => false,
    );
    if (done) options.log?.info("files: settings were imported");
    return done;
  }

  async function previewThrough(
    handler: FileHandler,
    text: string,
  ): Promise<SnapshotPreview | undefined> {
    const doc = current();
    if (!doc || !handler.import) return undefined;
    return previewOf(doc, await answerOf(handler, text));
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
          appVersion: options.version?.() ?? "",
          schemaVersion: SCHEMA_VERSION,
          createdAt: new Date(options.now()).toISOString(),
          scope: [...categories],
          state,
        }),
      );
    },
    /** Merges the categories a full backup's settings hold, as a full export's import does; the
     *  backup's import already took the restore point. */
    mergeState(state: Doc): Promise<boolean> {
      const doc = current();
      if (!doc) return Promise.resolve(false);
      const payload = migratedPayload(state);
      const merged = mergeCategories(doc, payload, detectCategories(payload));
      return save(merged).catch(() => false);
    },
    /** Imports the chosen categories a file holds; all of them when none are chosen. */
    async importAll(path: string, categories?: readonly string[]): Promise<boolean> {
      const doc = current();
      const raw = doc ? await parsed(path) : undefined;
      if (!doc || raw === undefined) return false;
      const payload = migratedPayload(raw);
      return importing(mergeCategories(doc, payload, chosenIn(payload, categories)));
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
    /** A handler's snapshot of a text, to preview; none when the handler fails or gives none. */
    previewThrough,
    /** The same for a file the handler reads. */
    async previewFile(handler: FileHandler, path: string): Promise<SnapshotPreview | undefined> {
      const raw = await readJson(path);
      return raw === undefined ? undefined : previewThrough(handler, raw);
    },
    /** Imports the chosen entities of a preview after the existing ones. */
    importPreview(
      preview: SnapshotPreview,
      chosen: readonly string[],
      picks?: CollectionPicks,
    ): Promise<boolean> {
      const doc = current();
      if (!doc) return Promise.resolve(false);
      return importing(applyBundle(doc, chosenOf(preview, new Set(chosen), picks), "merge"));
    },
    /** A file's text, for a handler that reads it. */
    readText: (path: string) => readJson(path),
    /** Writes a handler's text to a file. */
    writeText: (path: string, text: string) => writeJson(path, text),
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
