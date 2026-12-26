// One check's reading through the domain: the request resolved as the Home resolves it, and the
// games whose cells its conditions read are not known yet; and the inputs every alert follows, one
// subscription per kind for all of them.
import type { ResultState } from "@santojon/resolver";
import type { Broker, CellChange } from "../broker/broker";
import type { LibraryPort } from "../ports";
import type { Registry } from "../registry/registry";
import { definitionsOf } from "../shelves/aliases";
import { canonicalShelf } from "../shelves/canonical";
import type { FieldsInUse } from "../shelves/fields-in-use";
import { readsOf, type ShelfReads } from "../shelves/reads";
import { type ShelfResolver, shelfDependencies } from "../shelves/resolve";
import { schemaOf } from "../shelves/schema";
import { type AlertRequest, conditionsShelf } from "./requests";

type Doc = Record<string, unknown>;

/** What one check read. */
export interface Checked {
  readonly state: ResultState;
  readonly reason?: string;
  readonly ids: readonly number[];
  readonly total?: number;
  readonly undecided: ReadonlySet<number>;
}

export interface CheckerOptions {
  readonly resolver: ShelfResolver;
  readonly broker: Broker;
  readonly fieldsInUse: FieldsInUse;
  readonly document: () => Doc | undefined;
}

const reasonOf = (state: ResultState, absent: readonly string[]) =>
  state === "absent" && absent.length ? absent.join(", ") : undefined;

async function undecidedOf(
  broker: Broker,
  games: readonly number[],
  fields: readonly string[],
  signal: AbortSignal,
): Promise<Set<number>> {
  if (fields.length === 0 || games.length === 0) return new Set();
  const entities = [...new Set(games)].map(String);
  const { cells } = await broker.snapshot({ scope: "game", entities, fields }, signal);
  const unknown = (entity: string) =>
    fields.some((field) => cells.get(field)?.get(entity)?.state !== "known");
  return new Set(entities.filter(unknown).map(Number));
}

const NO_CONDITIONS: Doc = { id: "alert-conditions", source: { type: "filter", filter: {} } };

// The fields a request's conditions read, without those every shelf loads.
function conditionFields(fieldsInUse: FieldsInUse, request: AlertRequest): string[] {
  const base = new Set(fieldsInUse.readBy(canonicalShelf(NO_CONDITIONS, "shelf")));
  const conditions = canonicalShelf(conditionsShelf(request), "shelf");
  return fieldsInUse.readBy(conditions).filter((f) => !base.has(f));
}

/** Resolves a check's request and reads which of its games, and of the baseline's, are undecided. */
export function alertChecker(o: CheckerOptions) {
  return async (
    request: AlertRequest,
    baseline: readonly number[],
    signal: AbortSignal,
  ): Promise<Checked> => {
    const options = {
      signal,
      draft: true,
      globalDedupe: o.document()?.globalDedupeByName === true,
    };
    const result = request.smart
      ? await o.resolver.resolveSmartShelf(request.shelf, options)
      : await o.resolver.resolveShelf(request.shelf, options);
    const fields = conditionFields(o.fieldsInUse, request);
    const undecided = await undecidedOf(o.broker, [...result.ids, ...baseline], fields, signal);
    const reason = reasonOf(result.state, result.absent);
    return {
      state: result.state,
      ids: result.ids,
      total: result.total,
      undecided,
      ...(reason ? { reason } : {}),
    };
  };
}

export type AlertChecker = ReturnType<typeof alertChecker>;

export interface InputsOptions {
  readonly registry: Registry;
  readonly broker: Broker;
  readonly library: LibraryPort;
  readonly listChanges?: (listener: (lists: readonly string[]) => void) => () => void;
  /** Hears the online records that came. */
  readonly online?: (listener: () => void) => () => void;
}

/** What an alert's request reads, so a change makes due only the alerts it can move. */
export function readsOfRequest(request: AlertRequest, registry: Registry): ShelfReads {
  const { shelf, smart } = request;
  const source = smart
    ? { type: "smart", mode: shelf.mode, condition: shelf.condition, sort: shelf.sort }
    : (shelf.source as Doc | undefined);
  const read = shelfDependencies(shelf, source, definitionsOf(registry), schemaOf(registry));
  return readsOf(shelf, source, read);
}

type Reads = ReadonlyMap<string, ShelfReads>;
type Test = (reads: ShelfReads) => boolean;

const where = (reads: Reads, test: Test) =>
  [...reads].filter(([, r]) => r.everything || test(r)).map(([id]) => id);

function scopedFields(reads: Reads, broker: Broker, scope: string): string[] {
  const known = broker.fields();
  const all = [...reads.values()].flatMap((r) => [...r.fields]);
  return [...new Set(all)].filter((f) => known.get(f)?.descriptor.scope === scope).sort();
}

function cellsFollowed(o: InputsOptions, reads: Reads, heard: (ids: string[]) => void) {
  const game = scopedFields(reads, o.broker, "game");
  const device = scopedFields(reads, o.broker, "device");
  const changed = (cells: readonly CellChange[]) => {
    const fields = new Set(cells.map((c) => c.field));
    heard(where(reads, (r) => [...r.fields].some((f) => fields.has(f))));
  };
  const entities = o.library.apps().map((a) => String(a.appId));
  return [
    game.length
      ? o.broker.subscribe({ scope: "game", entities, fields: game }, changed)
      : undefined,
    device.length
      ? o.broker.subscribe({ scope: "device", entities: ["local"], fields: device }, changed)
      : undefined,
  ];
}

function namesIn(entry: { descriptor: { id: string; aliases?: unknown } }): string[] {
  const aliases = Array.isArray(entry.descriptor.aliases) ? entry.descriptor.aliases : [];
  const named = aliases.map((a) => (a as Doc).filterType ?? (a as Doc).sortKey);
  return [entry.descriptor.id, ...named.filter((n): n is string => typeof n === "string")];
}

function portsFollowed(o: InputsOptions, reads: Reads, heard: (ids: string[]) => void) {
  return [
    o.registry.subscribe((entry) => {
      const names = namesIn(entry);
      heard(where(reads, (r) => names.some((n) => r.named.has(n))));
    }),
    o.listChanges?.((lists) => heard(where(reads, (r) => lists.some((l) => r.gameLists.has(l))))),
    o.online?.(() => heard([...reads.keys()])),
  ];
}

/** Follows what the requests read, every alert together; hears the alerts whose data moved. */
export function alertInputs(o: InputsOptions) {
  return {
    reads: (request: AlertRequest) => readsOfRequest(request, o.registry),
    follow(reads: Reads, heard: (ids: readonly string[]) => void): () => void {
      const tell = (ids: string[]) => {
        if (ids.length) heard(ids);
      };
      let cells = cellsFollowed(o, reads, tell);
      const stops = portsFollowed(o, reads, tell);
      // A library that lists other apps changes the cells to follow too.
      const relisted = o.library.subscribe(() => {
        for (const stop of cells) stop?.();
        cells = cellsFollowed(o, reads, tell);
        tell(where(reads, (r) => r.library || r.libraryLists.size > 0));
      });
      return () => {
        relisted();
        for (const stop of [...cells, ...stops]) stop?.();
      };
    },
  };
}

export type AlertInputs = ReturnType<typeof alertInputs>;
