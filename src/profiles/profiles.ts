// Saved sets of settings the user switches to. Applying one replaces the document by its snapshot,
// keeping the profiles, what belongs to this install and, unless the profile includes them, the
// shelves.
import type { EnvironmentPort, Logger } from "../ports";
import {
  canonical,
  defaultSettings,
  fieldsOf,
  type Profile,
  type SettingsDocument,
  TABLE,
} from "../settings/model";

export const FACTORY_PROFILE_ID = "__factory__";
/** The stored name of the Default profile; screens show it translated. */
export const FACTORY_PROFILE_NAME = "Padrão";

const NAME_LENGTH = 64;
const SHELF_FIELDS = ["shelves", "smartShelves", "allShelvesOrder"];
// The live document's sync bookkeeping: an old copy in a profile would roll the cloud state back.
export const SYNC_BOOKKEEPING = ["syncTombstones", "preferencesUpdatedAt", "cloudSyncLastSyncedAt"];
// Pins, queues and tags are the user's, never a layout.
const GAME_LISTS = fieldsOf("account").filter(
  (field) => TABLE.fields[field]?.category === "game_lists",
);
// Never in a snapshot and never changed by applying one.
export const KEPT_ON_APPLY = [...fieldsOf("deviceLocal"), ...SYNC_BOOKKEEPING, ...GAME_LISTS];

export type ProfileNotice = "created" | "deleted" | "duplicated" | "renamed" | "saved";
export type ImportMode = "merge" | "replace";

export interface ProfilesStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
  requestSnapshot(kind: string): void;
}

export interface ProfileFiles {
  write(path: string, content: string): Promise<boolean>;
  /** The file's text, or undefined when it cannot be read. */
  read(path: string): Promise<string | undefined>;
}

export interface ProfilesOptions {
  readonly store: ProfilesStore;
  readonly environment: Pick<EnvironmentPort, "clock" | "random">;
  /** Takes the import safety snapshot at once; false when the import must not go on without it. */
  readonly snapshot: (kind: "import") => Promise<boolean>;
  readonly files?: ProfileFiles;
  /** The word duplicates and colliding imports take, in the user's language. */
  readonly copyWord?: () => string;
  readonly notify?: (notice: ProfileNotice) => void;
  readonly log?: Logger;
}

type Doc = Record<string, unknown>;

const profilesOf = (doc: SettingsDocument): Profile[] =>
  Array.isArray(doc.profiles) ? [...doc.profiles] : [];

// The profiles a file lists, bare or under `profiles`; none when it is not JSON or holds no list.
function profilesInFile(raw: string | undefined): unknown[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = (parsed as { profiles?: unknown } | null)?.profiles ?? parsed;
    return Array.isArray(list) ? list : undefined;
  } catch {
    return undefined;
  }
}

// The document after an import and how many profiles it adds; none when a merge adds nothing.
function afterImport(
  live: SettingsDocument,
  incoming: unknown[] | undefined,
  mode: ImportMode,
  imported: (raw: unknown, seen: Set<string>) => Profile | undefined,
): { doc: Doc; added: number } | undefined {
  if (!incoming) return undefined;
  const replacing = mode === "replace";
  const current = replacing ? [] : profilesOf(live);
  const seen = new Set(current.map((p) => p.name.trim().toLowerCase()));
  const added = incoming.flatMap((p) => imported(p, seen) ?? []);
  if (added.length === 0 && !replacing) return undefined;
  const fields = replacing ? { activeProfileName: null } : {};
  return { doc: { ...live, profiles: [...current, ...added], ...fields }, added: added.length };
}

function copyFields(next: Doc, from: SettingsDocument, fields: readonly string[]): void {
  for (const field of fields) {
    if (from[field] === undefined) delete next[field];
    else next[field] = from[field];
  }
}

export const keepShelfFields = (next: Doc, from: SettingsDocument): void =>
  copyFields(next, from, SHELF_FIELDS);
export const keepInstallFields = (next: Doc, from: SettingsDocument): void =>
  copyFields(next, from, KEPT_ON_APPLY);

/** The document as a profile keeps it: without the profiles, the active name, the tour flag and the install's own fields. */
export function takeSnapshot(doc: SettingsDocument): Doc {
  const { profiles: _p, activeProfileName: _n, showcaseSeen: _s, ...rest } = doc as Doc;
  for (const field of KEPT_ON_APPLY) delete rest[field];
  return rest;
}

/** Once seen on either side, the tour stays seen. */
export function stickyShowcaseSeen(live: SettingsDocument, incoming?: Doc): boolean | undefined {
  if (live.showcaseSeen === true || incoming?.showcaseSeen === true) return true;
  return live.showcaseSeen as boolean | undefined;
}

// A flag stored as 1 or 0 applies as the boolean it stands for.
function withFlags(snapshot: Doc): Doc {
  const out: Doc = { ...snapshot };
  for (const [field, value] of Object.entries(snapshot)) {
    if ((value === 0 || value === 1) && typeof TABLE.fields[field]?.default === "boolean")
      out[field] = value === 1;
  }
  return out;
}

/**
 * The document after applying a profile by hand or by a trigger, before the fields a trigger keeps:
 * the profile's snapshot over the live document, so what the snapshot lacks stays as it is.
 */
export function appliedDocument(live: SettingsDocument, profile: Profile, edits: Doc = {}): Doc {
  const next: Doc = {
    ...live,
    ...withFlags(profile.snapshot),
    profiles: profilesOf(live),
    activeProfileName: profile.name,
    showcaseSeen: stickyShowcaseSeen(live, profile.snapshot),
    ...edits,
  };
  if (!profile.linkShelves) keepShelfFields(next, live);
  keepInstallFields(next, live);
  return next;
}

/** The defaults with the plugin on, the live profiles and the install's own fields. */
export function factoryDocument(
  live: SettingsDocument,
  activeProfileName: string | null,
  keepShelves: boolean,
  edits: Doc = {},
): Doc {
  const defaults = defaultSettings();
  const next: Doc = {
    ...defaults,
    enabled: true,
    profiles: profilesOf(live),
    activeProfileName,
    showcaseSeen: stickyShowcaseSeen(live, defaults),
    ...edits,
  };
  if (keepShelves) keepShelfFields(next, live);
  keepInstallFields(next, live);
  return next;
}

function isNameTaken(profiles: readonly Profile[], name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (lower === FACTORY_PROFILE_NAME.toLowerCase()) return true;
  return profiles.some((p) => p.name.trim().toLowerCase() === lower);
}

export function profiles(options: ProfilesOptions) {
  const { store, environment } = options;
  const copyWord = () => options.copyWord?.() ?? "copy";
  const random = environment.random ?? Math.random;
  const now = () => new Date(environment.clock.now()).toISOString();
  const newId = () => `prof_${random().toString(36).slice(2, 10)}`;

  async function persist(next: Doc): Promise<boolean> {
    return store.save(next);
  }

  // A switch carries its safety snapshot in its own save, when it changes anything.
  async function switchTo(next: Doc, live: SettingsDocument): Promise<void> {
    if (canonical(next) !== canonical(live)) store.requestSnapshot("profile");
    await persist(next);
  }

  function withProfiles(live: SettingsDocument, list: Profile[], fields: Doc = {}): Doc {
    return { ...live, profiles: list, ...fields };
  }

  function imported(raw: unknown, seen: Set<string>): Profile | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const p = raw as Doc;
    if (typeof p.name !== "string" || !p.name.trim()) return undefined;
    if (typeof p.snapshot !== "object" || p.snapshot === null) return undefined;
    const stem = p.name.trim();
    let name = stem.slice(0, NAME_LENGTH);
    for (let n = 2; seen.has(name.toLowerCase()); n += 1)
      name = `${stem.slice(0, 56)} (${copyWord()} ${n})`.slice(0, NAME_LENGTH);
    seen.add(name.toLowerCase());
    return {
      id: newId(),
      name,
      createdAt: typeof p.createdAt === "string" ? p.createdAt : now(),
      snapshot: p.snapshot as Doc,
      trigger: p.trigger as Profile["trigger"],
      ...(p.linkShelves === true ? { linkShelves: true } : {}),
    };
  }

  return {
    async create(name: string, linkShelves = false): Promise<Profile | undefined> {
      const live = store.current();
      if (!live) return undefined;
      const trimmed = (name || "").trim().slice(0, NAME_LENGTH);
      const list = profilesOf(live);
      if (!trimmed || isNameTaken(list, trimmed)) return undefined;
      const profile: Profile = {
        id: newId(),
        name: trimmed,
        createdAt: now(),
        snapshot: takeSnapshot(live),
        ...(linkShelves ? { linkShelves: true } : {}),
      };
      await persist(withProfiles(live, [...list, profile], { activeProfileName: trimmed }));
      options.notify?.("created");
      return profile;
    },

    async apply(id: string): Promise<boolean> {
      const live = store.current();
      const profile = live && profilesOf(live).find((p) => p.id === id);
      if (!live || !profile) return false;
      await switchTo(appliedDocument(live, profile), live);
      options.log?.info("profiles: a profile was applied");
      return true;
    },

    async applyFactory(resetShelves = false): Promise<void> {
      const live = store.current();
      if (!live) return;
      await switchTo(factoryDocument(live, null, !resetShelves), live);
      options.log?.info("profiles: the factory profile was applied", { resetShelves });
    },

    async setLinkShelves(id: string, linkShelves: boolean): Promise<boolean> {
      const live = store.current();
      const list = live ? profilesOf(live) : [];
      const target = list.find((p) => p.id === id);
      if (!live || !target || !!target.linkShelves === linkShelves) return false;
      const next = list.map((p) => {
        if (p.id !== id) return p;
        const { linkShelves: _old, ...rest } = p;
        return linkShelves ? { ...rest, linkShelves: true } : rest;
      });
      await persist(withProfiles(live, next));
      return true;
    },

    async remove(id: string): Promise<boolean> {
      const live = store.current();
      const list = live ? profilesOf(live) : [];
      const target = list.find((p) => p.id === id);
      if (!live || !target) return false;
      const active = live.activeProfileName === target.name ? null : live.activeProfileName;
      await persist(
        withProfiles(
          live,
          list.filter((p) => p.id !== id),
          { activeProfileName: active },
        ),
      );
      options.notify?.("deleted");
      return true;
    },

    async duplicate(id: string): Promise<Profile | undefined> {
      const live = store.current();
      const list = live ? profilesOf(live) : [];
      const source = list.find((p) => p.id === id);
      if (!live || !source) return undefined;
      let name = `${source.name} (${copyWord()})`.slice(0, NAME_LENGTH);
      for (let n = 2; isNameTaken(list, name); n += 1)
        name = `${source.name} (${copyWord()} ${n})`.slice(0, NAME_LENGTH);
      const profile: Profile = {
        id: newId(),
        name,
        createdAt: now(),
        snapshot: source.snapshot,
        ...(source.linkShelves ? { linkShelves: true } : {}),
      };
      await persist(withProfiles(live, [...list, profile]));
      options.notify?.("duplicated");
      return profile;
    },

    async rename(id: string, newName: string): Promise<boolean> {
      const live = store.current();
      const trimmed = (newName || "").trim().slice(0, NAME_LENGTH);
      const list = live ? profilesOf(live) : [];
      const before = list.find((p) => p.id === id);
      if (!live || !trimmed || isNameTaken(list, trimmed) || !before) return false;
      const active = live.activeProfileName === before.name ? trimmed : live.activeProfileName;
      await persist(
        withProfiles(
          live,
          list.map((p) => (p.id === id ? { ...p, name: trimmed } : p)),
          { activeProfileName: active },
        ),
      );
      options.notify?.("renamed");
      return true;
    },

    async update(id: string): Promise<boolean> {
      const live = store.current();
      const list = live ? profilesOf(live) : [];
      if (!live || !list.some((p) => p.id === id)) return false;
      const snapshot = takeSnapshot(live);
      await persist(
        withProfiles(
          live,
          list.map((p) => (p.id === id ? { ...p, snapshot } : p)),
        ),
      );
      options.notify?.("saved");
      return true;
    },

    async setTrigger(id: string, trigger: unknown): Promise<boolean> {
      const live = store.current();
      if (!live) return false;
      const t = trigger as { mode?: unknown; rules?: unknown } | undefined;
      const clean =
        t && Array.isArray(t.rules) && t.rules.length > 0
          ? { mode: t.mode === "all" ? "all" : "any", rules: t.rules }
          : undefined;
      if (id === FACTORY_PROFILE_ID) {
        await persist({ ...live, factoryProfileTrigger: clean });
        return true;
      }
      const list = profilesOf(live);
      if (!list.some((p) => p.id === id)) return false;
      await persist(
        withProfiles(
          live,
          list.map((p) => (p.id === id ? { ...p, trigger: clean } : p)),
        ),
      );
      return true;
    },

    async toggleHidden(id: string): Promise<void> {
      const live = store.current();
      const list = live ? profilesOf(live) : [];
      if (!live || !list.some((p) => p.id === id)) return;
      await persist(
        withProfiles(
          live,
          list.map((p) => (p.id === id ? { ...p, hidden: !p.hidden } : p)),
        ),
      );
    },

    async setOrder(ids: readonly string[]): Promise<void> {
      const live = store.current();
      if (!live) return;
      const list = profilesOf(live);
      const byId = new Map(list.map((p) => [p.id, p]));
      const ordered = ids.flatMap((id) => byId.get(id) ?? []);
      for (const p of list) if (!ids.includes(p.id)) ordered.push(p);
      if (ordered.length !== list.length) return;
      await persist(withProfiles(live, ordered));
    },

    async detach(): Promise<void> {
      const live = store.current();
      if (!live || live.activeProfileName == null) return;
      await persist({ ...live, activeProfileName: null });
    },

    async exportTo(path: string, onlyId?: string): Promise<boolean> {
      const live = store.current();
      if (!live || !options.files) return false;
      const list = profilesOf(live);
      const payload = {
        profileVersion: 1,
        exportedAt: now(),
        profiles: onlyId ? list.filter((p) => p.id === onlyId) : list,
      };
      return options.files.write(path, JSON.stringify(payload, null, 2));
    },

    async importFrom(path: string, mode: ImportMode = "merge"): Promise<number> {
      const live = store.current();
      const raw = live && (await options.files?.read(path));
      const next = live && afterImport(live, profilesInFile(raw), mode, imported);
      // Without a restore point the import changes nothing.
      if (!next || !(await options.snapshot("import").catch(() => false))) return 0;
      await persist(next.doc);
      return next.added;
    },
  };
}

export type Profiles = ReturnType<typeof profiles>;
