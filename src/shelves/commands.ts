// The commands that change shelves and smart shelves, each one save through the store, and the
// event each saved command raises. A command that changes nothing saves nothing.
import { kindOfList, withoutAlertsOn } from "../alerts/targets";
import type { EnvironmentPort } from "../ports";
import { resetCategories } from "../settings/categories";
import type { SettingsDocument, Shelf } from "../settings/model";

export type ShelfChange = "added" | "changed" | "removed" | "order";

export interface ShelfEvent {
  readonly shelf: string;
  readonly change: ShelfChange;
}

export interface CommandsStore {
  current(): SettingsDocument | undefined;
  save(doc: SettingsDocument): Promise<boolean>;
}

export interface ShelfCommandsOptions {
  readonly store: CommandsStore;
  readonly environment: Pick<EnvironmentPort, "random">;
  /** Takes a manual snapshot at once, before a command that folds one shelf into another. */
  readonly snapshot?: () => Promise<unknown>;
}

type Doc = Record<string, unknown>;
type Row = Shelf & Doc;
type ListName = "shelves" | "smartShelves";

/** The kinds a reset puts back to their defaults, each by its settings category. */
export type ResetKind = "shelves" | "smart";
const LIST_OF: Readonly<Record<ResetKind, ListName>> = {
  shelves: "shelves",
  smart: "smartShelves",
};

// A manual order the menus build stays within the editors' largest limit.
const MANUAL_CAP = 50;

const rowsOf = (doc: SettingsDocument, list: ListName): Row[] =>
  Array.isArray(doc[list]) ? [...(doc[list] as Row[])] : [];

function listHolding(doc: SettingsDocument, id: string): ListName | undefined {
  if (rowsOf(doc, "shelves").some((s) => s.id === id)) return "shelves";
  return rowsOf(doc, "smartShelves").some((s) => s.id === id) ? "smartShelves" : undefined;
}

/** The ids of the unified Home list: the saved order first, then every other shelf. */
export function unifiedShelfIds(doc: SettingsDocument): string[] {
  const all = [...rowsOf(doc, "shelves"), ...rowsOf(doc, "smartShelves")].map((s) => s.id);
  const known = new Set(all);
  const saved = (
    Array.isArray(doc.allShelvesOrder) ? (doc.allShelvesOrder as string[]) : []
  ).filter((id) => known.has(id));
  const placed = new Set(saved);
  return [...saved, ...all.filter((id) => !placed.has(id))];
}

/** Moves `id` past the next id `shown` accepts, the others staying; undefined when there is none. */
export function moveAmongShown(
  ids: readonly string[],
  id: string,
  direction: -1 | 1,
  shown: (id: string) => boolean,
): string[] | undefined {
  const from = ids.indexOf(id);
  if (from < 0) return undefined;
  let to = from + direction;
  while (to >= 0 && to < ids.length && !shown(ids[to] as string)) to += direction;
  if (to < 0 || to >= ids.length) return undefined;
  const next = ids.filter((x) => x !== id);
  next.splice(next.indexOf(ids[to] as string) + (direction > 0 ? 1 : 0), 0, id);
  return next;
}

const shownByFlags = (doc: SettingsDocument) => {
  const shown = new Set(
    [...rowsOf(doc, "shelves"), ...rowsOf(doc, "smartShelves")]
      .filter((s) => s.enabled !== false && s.hidden !== true)
      .map((s) => s.id),
  );
  return (id: string) => shown.has(id);
};

function movedIds(
  doc: SettingsDocument,
  list: ListName,
  id: string,
  direction: -1 | 1,
  shown?: (id: string) => boolean,
): string[] | undefined {
  const ids =
    doc.unifiedListEnabled === true ? unifiedShelfIds(doc) : rowsOf(doc, list).map((s) => s.id);
  return moveAmongShown(ids, id, direction, shown ?? shownByFlags(doc));
}

// The Home order with `id` first: the unified list's, kept once the list is on or was ordered.
function withFirst(doc: SettingsDocument, id: string): SettingsDocument {
  const kept = doc.unifiedListEnabled === true || Array.isArray(doc.allShelvesOrder);
  if (!kept) return doc;
  return { ...doc, allShelvesOrder: [id, ...unifiedShelfIds(doc).filter((x) => x !== id)] };
}

function reorderById<T extends { id: string }>(list: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(list.map((item) => [item.id, item] as const));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export function shelfCommands(options: ShelfCommandsOptions) {
  const { store } = options;
  const listeners = new Set<(event: ShelfEvent) => void>();
  const random = options.environment.random ?? Math.random;

  const newId = () => `s_${random().toString(16).slice(2, 10)}`;

  function hear(event: ShelfEvent) {
    for (const listener of Array.from(listeners)) {
      try {
        listener(event);
      } catch {
        // A listener that throws stops only itself.
      }
    }
  }

  // The store shows the document at once and writes it after; the events go out as it shows,
  // so a shelf follows the change as soon as the screen does.
  async function commit(next: Doc, ...events: ShelfEvent[]): Promise<boolean> {
    const before = store.current();
    const saving = store.save(next);
    if (store.current() !== before) for (const event of events) hear(event);
    return saving;
  }

  async function patchRow(id: string, patch: (row: Row) => Doc, change: ShelfChange = "changed") {
    const doc = store.current();
    const list = doc && listHolding(doc, id);
    if (!doc || !list) return false;
    const rows = rowsOf(doc, list);
    const index = rows.findIndex((s) => s.id === id);
    const row = rows[index] as Row;
    const next = { ...row, ...patch(row) } as Row;
    if (JSON.stringify(row) === JSON.stringify(next)) return false;
    rows[index] = next;
    return commit({ ...doc, [list]: rows }, { shelf: id, change });
  }

  return {
    subscribe(listener: (event: ShelfEvent) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Adds a shelf after `afterId`, or first. */
    async add(shelf: Partial<Row>, afterId?: string): Promise<Row | undefined> {
      const doc = store.current();
      if (!doc) return undefined;
      const row = { ...shelf, id: shelf.id ?? newId() } as Row;
      const rows = rowsOf(doc, "shelves");
      const at = afterId ? rows.findIndex((s) => s.id === afterId) : -1;
      if (at >= 0) rows.splice(at + 1, 0, row);
      else rows.unshift(row);
      return (await commit({ ...doc, shelves: rows }, { shelf: row.id, change: "added" }))
        ? row
        : undefined;
    },

    /** Adds a shelf first on the Home, in its list and in the unified order. */
    async addFirst(shelf: Partial<Row>): Promise<Row | undefined> {
      const doc = store.current();
      if (!doc) return undefined;
      const row = { ...shelf, id: shelf.id ?? newId() } as Row;
      const next = withFirst({ ...doc, shelves: [row, ...rowsOf(doc, "shelves")] }, row.id);
      return (await commit(next, { shelf: row.id, change: "added" })) ? row : undefined;
    },

    /** Adds a smart shelf first. */
    async addSmart(shelf: Partial<Row>): Promise<Row | undefined> {
      const doc = store.current();
      if (!doc) return undefined;
      const row = { ...shelf, id: shelf.id ?? newId() } as Row;
      const rows = [row, ...rowsOf(doc, "smartShelves")];
      return (await commit({ ...doc, smartShelves: rows }, { shelf: row.id, change: "added" }))
        ? row
        : undefined;
    },

    change: (id: string, fields: Doc) => patchRow(id, () => fields),

    async remove(id: string): Promise<boolean> {
      const doc = store.current();
      const list = doc && listHolding(doc, id);
      if (!doc || !list) return false;
      // The alerts that follow the shelf go in the same save.
      const kept = withoutAlertsOn(doc, kindOfList(list), id);
      return commit(
        { ...kept, [list]: rowsOf(doc, list).filter((s) => s.id !== id) },
        { shelf: id, change: "removed" },
      );
    },

    /** A copy right after the shelf, titled with the user's language's copy word. */
    async duplicate(id: string, copySuffix: string): Promise<Row | undefined> {
      const doc = store.current();
      const list = doc && listHolding(doc, id);
      if (!doc || !list) return undefined;
      const rows = rowsOf(doc, list);
      const index = rows.findIndex((s) => s.id === id);
      const source = rows[index] as Row;
      const copy = {
        ...structuredClone(source),
        id: newId(),
        title: `${source.title} ${copySuffix}`.trim(),
      };
      rows.splice(index + 1, 0, copy);
      return (await commit({ ...doc, [list]: rows }, { shelf: copy.id, change: "added" }))
        ? copy
        : undefined;
    },

    /** Folds `sourceId` into `targetId` as a union, after a manual snapshot. */
    async compose(sourceId: string, targetId: string): Promise<boolean> {
      const doc = store.current();
      const rows = doc ? rowsOf(doc, "shelves") : [];
      const source = rows.find((s) => s.id === sourceId);
      const target = rows.find((s) => s.id === targetId);
      if (!doc || !source || !target) return false;
      await options.snapshot?.().catch(() => {});
      const composite = {
        type: "composite",
        combine: "union",
        sources: [target.source, source.source],
      };
      const shelves = rows
        .filter((s) => s.id !== sourceId)
        .map((s) => (s.id === targetId ? { ...s, source: composite } : s));
      return commit({ ...doc, shelves }, { shelf: targetId, change: "changed" });
    },

    /** Moves a shelf past the next one the Home shows, in the list the panel shows; `shown` names
     *  the rows on screen, else every shelf on and not hidden counts. */
    async move(id: string, direction: -1 | 1, shown?: (id: string) => boolean): Promise<boolean> {
      const doc = store.current();
      const list = doc && listHolding(doc, id);
      if (!doc || !list) return false;
      const unified = doc.unifiedListEnabled === true;
      const moved = movedIds(doc, list, id, direction, shown);
      if (!moved) return false;
      const next = unified
        ? { ...doc, allShelvesOrder: moved }
        : { ...doc, [list]: reorderById(rowsOf(doc, list), moved) };
      return commit(next, { shelf: id, change: "order" });
    },

    /** Whether `move` would move the shelf that way. */
    canMove(id: string, direction: -1 | 1, shown?: (id: string) => boolean): boolean {
      const doc = store.current();
      const list = doc && listHolding(doc, id);
      return !!doc && !!list && movedIds(doc, list, id, direction, shown) !== undefined;
    },

    /** The shelves in the given order; nothing when the ids do not name every shelf. */
    async reorder(ids: readonly string[]): Promise<boolean> {
      const doc = store.current();
      if (!doc) return false;
      const rows = rowsOf(doc, "shelves");
      const reordered = reorderById(rows, ids);
      if (reordered.length !== rows.length) return false;
      return commit({ ...doc, shelves: reordered }, { shelf: ids[0] ?? "", change: "order" });
    },

    /** The smart shelves in the given order; nothing when the ids do not name every one. */
    async reorderSmart(ids: readonly string[]): Promise<boolean> {
      const doc = store.current();
      if (!doc) return false;
      const rows = rowsOf(doc, "smartShelves");
      const reordered = reorderById(rows, ids);
      if (reordered.length !== rows.length) return false;
      return commit({ ...doc, smartShelves: reordered }, { shelf: ids[0] ?? "", change: "order" });
    },

    /** Swaps a smart shelf with its neighbour in the smart list. */
    async moveSmart(id: string, direction: -1 | 1): Promise<boolean> {
      const doc = store.current();
      if (!doc) return false;
      const rows = rowsOf(doc, "smartShelves");
      const from = rows.findIndex((s) => s.id === id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= rows.length) return false;
      [rows[from], rows[to]] = [rows[to] as Row, rows[from] as Row];
      return commit({ ...doc, smartShelves: rows }, { shelf: id, change: "order" });
    },

    /** The shelves, or the smart shelves, back to their defaults as the 3.4.2 reset of that kind
     *  wrote them, with a removed event for each shelf that goes. */
    async reset(kind: ResetKind): Promise<boolean> {
      const doc = store.current();
      if (!doc) return false;
      const next = resetCategories(doc, [kind]);
      if (JSON.stringify(next) === JSON.stringify(doc)) return false;
      const gone = rowsOf(doc, LIST_OF[kind]).map(
        (s): ShelfEvent => ({ shelf: s.id, change: "removed" }),
      );
      return commit(next, ...gone);
    },

    toggleHidden: (id: string) => patchRow(id, (row) => ({ hidden: !row.hidden })),

    /** Flips one of a shelf's switches, such as a highlight option. */
    toggle: (id: string, field: string) => patchRow(id, (row) => ({ [field]: !row[field] })),

    canAppend(id: string, appId: number): boolean {
      const doc = store.current();
      const list = doc && listHolding(doc, id);
      const row = list ? rowsOf(doc as SettingsDocument, list).find((s) => s.id === id) : undefined;
      if (!row) return false;
      const manual = Array.isArray(row.manualOrder) ? (row.manualOrder as number[]) : [];
      const cap = Math.min(typeof row.limit === "number" ? row.limit : MANUAL_CAP, MANUAL_CAP);
      return !manual.includes(appId) && manual.length < cap;
    },

    /** Puts a game at the end of the manual order, turning the shelf to manual. */
    addGame: (id: string, appId: number) =>
      patchRow(id, (row) => {
        const manual = Array.isArray(row.manualOrder) ? (row.manualOrder as number[]) : [];
        const patch: Doc = { sort: "manual", sortReverse: false, manualOrder: [...manual, appId] };
        if (row.sort !== "manual")
          patch.manualBaseSort = typeof row.sort === "string" ? row.sort : "alphabetical";
        return patch;
      }),

    removeGame: (id: string, appId: number) =>
      patchRow(id, (row) => ({
        manualOrder: (Array.isArray(row.manualOrder) ? (row.manualOrder as number[]) : []).filter(
          (x) => x !== appId,
        ),
      })),
  };
}

export type ShelfCommands = ReturnType<typeof shelfCommands>;
