// The answers the broker keeps: one column for a field under an account, with a cell for each
// entity. What a set of entities reads of a column stays with it and is read again only where a
// cell changed, so one game's change costs that game and not the library.
import type { CellState, FieldValue } from "@santojon/resolver";

export interface CellRead {
  readonly state: CellState;
  readonly value?: FieldValue;
  /** When a known value turns stale. */
  readonly expires?: number;
}

export interface Answer {
  readonly value?: FieldValue;
  readonly state: "known" | "unknown" | "error" | "offline";
  readonly at: number;
  readonly expires?: number;
  readonly stale: boolean;
}

export interface Column {
  readonly provider: string;
  /** Empty for a field that does not depend on the account. */
  readonly account: string;
  readonly field: string;
  readonly cells: ReadonlyMap<string, Answer>;
}

/** What a set of entities reads of a column. */
export interface Row {
  /** Each entity's cell as it was last answered. */
  readonly cells: ReadonlyMap<string, CellRead>;
  /** The entities the cache cannot answer now: never asked, stale, past their age or failed. */
  readonly wanting: ReadonlySet<string>;
}

/** The entities of a query, once each. */
export interface EntityList {
  readonly ids: readonly string[];
  readonly has: ReadonlySet<string>;
}

export const LOADING: CellRead = { state: "loading" };

// Enough for the library and the lists of a few shelves.
const LISTS_KEPT = 8;
// Past this many changes a column's rows are read anew.
const CHANGES_KEPT = 4_000;

interface OwnColumn extends Column {
  readonly cells: Map<string, Answer>;
  /** The entities whose cells changed, in order. */
  changes: string[];
  /** When each cell was answered, in the order of the answers and the reads. */
  readonly turns: Map<string, number>;
}

interface OwnRow {
  cells: Map<string, CellRead>;
  readonly wanting: Set<string>;
  /** When the first of its cells passes its age. */
  until: number;
  changes: readonly string[];
  seen: number;
  turn: number;
}

interface OwnList extends EntityList {
  readonly rows: WeakMap<Column, OwnRow>;
}

const expired = (answer: Answer, at: number) =>
  answer.expires !== undefined && answer.expires <= at;
const outdated = (answer: Answer, at: number) =>
  answer.stale || answer.state === "error" || expired(answer, at);

/** Whether the cache has nothing to show for a cell. */
export const unanswered = (answer: Answer | undefined, at: number) =>
  !answer || (answer.value === undefined && outdated(answer, at));

/** A kept answer as a consumer reads it. */
export function readAnswer(answer: Answer, at: number): CellRead {
  const { state, value, expires } = answer;
  if (state === "error" && value !== undefined) return { state: "stale", value };
  if (state !== "known") return { state };
  return { state: answer.stale || expired(answer, at) ? "stale" : "known", value, expires };
}

const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
const sameAnswer = (a: Answer | undefined, b: Answer) =>
  a !== undefined && a.state === b.state && a.stale === b.stale && sameValue(a.value, b.value);
export const sameRead = (a: CellRead | undefined, b: CellRead) =>
  a !== undefined && a.state === b.state && a.expires === b.expires && sameValue(a.value, b.value);

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export type Cells = ReturnType<typeof createCells>;

export function createCells(now: () => number) {
  const providers = new Map<string, Map<string, OwnColumn>>();
  let lists: OwnList[] = [];
  let size = 0;
  let turn = 0;

  const columnsOf = (provider: string): Column[] => [...(providers.get(provider)?.values() ?? [])];

  function column(provider: string, account: string, field: string): Column {
    const own = providers.get(provider) ?? new Map<string, OwnColumn>();
    providers.set(provider, own);
    const id = `${account}\u0000${field}`;
    const kept = own.get(id);
    if (kept) return kept;
    const made = { provider, account, field, cells: new Map(), changes: [], turns: new Map() };
    own.set(id, made);
    return made;
  }

  function changed(own: OwnColumn, entity: string) {
    if (own.changes.length >= CHANGES_KEPT) own.changes = [];
    own.changes.push(entity);
  }

  /** Keeps an answer; true when it reads otherwise than the one before. */
  function put(at: Column, entity: string, next: Answer): boolean {
    const own = at as OwnColumn;
    const earlier = own.cells.get(entity);
    const same = sameAnswer(earlier, next);
    if (!earlier) size += 1;
    own.cells.set(entity, next);
    own.turns.set(entity, ++turn);
    if (!same || earlier?.expires !== next.expires) changed(own, entity);
    return !same;
  }

  /** Marks a cell to ask again; true when it was not marked yet. */
  function outdate(at: Column, entity: string): boolean {
    const own = at as OwnColumn;
    const answer = own.cells.get(entity);
    if (!answer || answer.stale) return false;
    own.cells.set(entity, { ...answer, stale: true });
    changed(own, entity);
    return true;
  }

  function forget(at: Column, entity: string) {
    const own = at as OwnColumn;
    if (!own.cells.delete(entity)) return;
    own.turns.delete(entity);
    size -= 1;
    changed(own, entity);
  }

  function drop(at: Column) {
    size -= at.cells.size;
    providers.get(at.provider)?.delete(`${at.account}\u0000${at.field}`);
  }

  /** The list of a query's entities, the same one for the same entities in the same order. */
  function listOf(entities: readonly string[]): EntityList {
    const has = new Set(entities);
    const ids = has.size === entities.length ? entities : [...has];
    const kept = lists.find((l) => sameIds(l.ids, ids));
    const list = kept ?? { ids: [...ids], has, rows: new WeakMap() };
    lists = [list, ...lists.filter((l) => l !== list)].slice(0, LISTS_KEPT);
    return list;
  }

  const answered = (own: OwnColumn, entity: string, at: number): Answer | undefined => {
    const answer = own.cells.get(entity);
    return answer && !outdated(answer, at) ? answer : undefined;
  };

  // Reads a cell into a row. One the cache cannot answer keeps what it read before.
  function readInto(row: OwnRow, own: OwnColumn, entity: string, at: number) {
    const answer = answered(own, entity, at);
    if (!answer) {
      row.wanting.add(entity);
      return;
    }
    row.wanting.delete(entity);
    row.until = Math.min(row.until, answer.expires ?? Number.POSITIVE_INFINITY);
    row.cells.set(entity, readAnswer(answer, at));
  }

  function readWhole(own: OwnColumn, list: OwnList, at: number): OwnRow {
    const row: OwnRow = {
      cells: new Map(list.ids.map((id) => [id, LOADING])),
      wanting: new Set(),
      until: Number.POSITIVE_INFINITY,
      changes: own.changes,
      seen: own.changes.length,
      turn: 0,
    };
    for (const id of list.ids) readInto(row, own, id, at);
    list.rows.set(own, row);
    return row;
  }

  // Whether an entity's cell reads otherwise than the row has it.
  function differs(row: OwnRow, own: OwnColumn, entity: string, at: number): boolean {
    const answer = answered(own, entity, at);
    return answer !== undefined && !sameRead(row.cells.get(entity), readAnswer(answer, at));
  }

  // The consumers hold the row's map, so one that changes gives its place to a copy.
  function readChanges(row: OwnRow, own: OwnColumn, list: OwnList, at: number) {
    const entities = new Set(own.changes.slice(row.seen).filter((id) => list.has.has(id)));
    row.seen = own.changes.length;
    if ([...entities].some((id) => differs(row, own, id, at))) row.cells = new Map(row.cells);
    for (const id of entities) readInto(row, own, id, at);
  }

  /** What a list reads of a column now. */
  function row(at: Column, of: EntityList): Row {
    const own = at as OwnColumn;
    const list = of as OwnList;
    const time = now();
    const kept = list.rows.get(own);
    const whole = !kept || kept.changes !== own.changes || kept.until <= time;
    const read = whole ? readWhole(own, list, time) : kept;
    if (read.seen < own.changes.length) readChanges(read, own, list, time);
    read.turn = ++turn;
    return read;
  }

  // The last answer or read of a cell.
  const lastTurn = (own: OwnColumn, entity: string, reads: readonly OwnList[]) =>
    reads.reduce(
      (last, list) => (list.has.has(entity) ? Math.max(last, list.rows.get(own)?.turn ?? 0) : last),
      own.turns.get(entity) ?? 0,
    );

  /** Forgets up to `count` cells `free` lets go, the least recently read first. */
  function forgetOldest(count: number, free: (at: Column) => (entity: string) => boolean) {
    const columns = [...providers.values()].flatMap((own) => [...own.values()]);
    const found = columns.flatMap((own) =>
      [...own.cells.keys()]
        .filter(free(own))
        .map((entity) => ({ own, entity, turn: lastTurn(own, entity, lists) })),
    );
    found.sort((a, b) => a.turn - b.turn);
    for (const { own, entity } of found.slice(0, count)) forget(own, entity);
  }

  return {
    column,
    columnsOf,
    columns: (): Column[] => [...providers.keys()].flatMap(columnsOf),
    /** How many cells are kept. */
    size: () => size,
    keeps: (provider: string) => columnsOf(provider).some((c) => c.cells.size > 0),
    put,
    outdate,
    expired: (answer: Answer) => expired(answer, now()),
    drop,
    listOf,
    row,
    forgetOldest,
    clear() {
      providers.clear();
      lists = [];
      size = 0;
    },
  };
}
