// A Steam collections port over the list the Library fake gives, keeping every change asked.
import type {
  LibraryList,
  SteamCollectionChange,
  SteamCollectionsPort,
  SteamCollectionsReport,
} from "../../src/ports";

type Edit = (list: LibraryList) => LibraryList | undefined;

const OFFERS: SteamCollectionsReport = {
  store: true,
  ready: true,
  confirmed: true,
  create: true,
  rename: true,
  add: true,
  remove: true,
  delete: true,
};
const DYNAMIC_TOO = { confirmedDynamic: true, createDynamic: true };
const NOT_FOUND = { ok: false, reason: "not-found" } as const;

export interface FakeSteamCollections {
  readonly port: SteamCollectionsPort;
  /** The collections, the list the Library fake reads. */
  readonly lists: LibraryList[];
  /** Every change asked, in order, as its member's name and arguments. */
  readonly calls: unknown[][];
  /** Changes what the report says. */
  offer(over: Partial<SteamCollectionsReport>): void;
  /** The next change answers `change` and leaves the lists alone, unless `applied`. */
  next(change: SteamCollectionChange, applied?: boolean): void;
  /** Apps no collection takes: a change that names one ends partial. */
  refuse(appIds: readonly number[]): void;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function edit(lists: LibraryList[], id: string, change: Edit): boolean {
  const at = lists.findIndex((l) => l.id === id);
  if (at < 0) return false;
  const next = change(lists[at] as LibraryList);
  lists.splice(at, 1, ...(next ? [next] : []));
  return true;
}

function ended(id: string, left: number[]): SteamCollectionChange {
  return left.length > 0
    ? { ok: true, result: "partial", id, left }
    : { ok: true, result: "done", id };
}

/** The port over `lists`; with `dynamic`, it makes dynamic collections too and reports so. */
export function fakeSteamCollections(
  lists: LibraryList[] = [],
  dynamic = false,
): FakeSteamCollections {
  const calls: unknown[][] = [];
  const queued: { change: SteamCollectionChange; applied: boolean }[] = [];
  const refused = new Set<number>();
  let report: SteamCollectionsReport = dynamic ? { ...OFFERS, ...DYNAMIC_TOO } : OFFERS;

  const taken = (ids: readonly number[]) => ids.filter((id) => !refused.has(id));
  const left = (ids: readonly number[]) => ids.filter((id) => refused.has(id));
  const changed = (id: string, change: Edit, stayed: number[] = []) =>
    edit(lists, id, change) ? ended(id, stayed) : NOT_FOUND;

  async function answer(call: unknown[], apply: () => SteamCollectionChange) {
    calls.push(call);
    const scripted = queued.shift();
    if (!scripted) return apply();
    if (scripted.applied) apply();
    return scripted.change;
  }

  function make(name: string, more: Partial<LibraryList>, stayed: number[]): SteamCollectionChange {
    if (lists.some((l) => sameName(l.name, name))) return { ok: false, reason: "name-taken" };
    const id = `made-${calls.length}`;
    lists.push({ id, name, appIds: [], ...more });
    return ended(id, stayed);
  }

  const port: SteamCollectionsPort = {
    create: (name, appIds = []) =>
      answer(["create", name, [...appIds]], () =>
        make(name, { appIds: taken(appIds) }, left(appIds)),
      ),
    rename: (id, name) => answer(["rename", id, name], () => changed(id, (l) => ({ ...l, name }))),
    add: (id, appIds) =>
      answer(["add", id, [...appIds]], () =>
        changed(
          id,
          (l) => ({ ...l, appIds: [...new Set([...l.appIds, ...taken(appIds)])] }),
          left(appIds),
        ),
      ),
    remove: (id, appIds) =>
      answer(["remove", id, [...appIds]], () =>
        changed(id, (l) => ({ ...l, appIds: l.appIds.filter((a) => !appIds.includes(a)) })),
      ),
    delete: (id) => answer(["delete", id], () => changed(id, () => undefined)),
    report: () => report,
    ...(dynamic && {
      createDynamic: (name, filter) =>
        answer(["createDynamic", name, filter], () => make(name, { dynamic: true }, [])),
    }),
  };

  return {
    port,
    lists,
    calls,
    offer(over) {
      report = { ...report, ...over };
    },
    next(change, applied = false) {
      queued.push({ change, applied });
    },
    refuse(appIds) {
      for (const id of appIds) refused.add(id);
    },
  };
}
