// Steam collections made from shelves. Each change is asked of the place once, on the user's
// press, and the link it leaves is kept on this device; nothing here asks again by itself.
import type {
  LibraryPort,
  SteamCollectionChange,
  SteamCollectionFilter,
  SteamCollectionRefusal,
  SteamCollectionsPort,
  SteamCollectionsReport,
  StoragePort,
} from "../ports";
import { nameTaken } from "./copy";
import { type CollectionLink, type CopyScope, type Links, linkBook, linkOf } from "./links";

export interface CollectionsDeps {
  readonly port: SteamCollectionsPort;
  readonly storage: StoragePort;
  readonly library?: LibraryPort;
  /** The signed-in account's key; undefined while unknown. */
  account(): string | undefined;
  now(): number;
}

/** What a press came to. */
export type ChangeOutcome =
  | {
      readonly ok: true;
      /** How many games stayed as they were. */
      readonly left: number;
      /** The link to the new collection could not be kept: it lasts until the next start. */
      readonly unkept?: true;
    }
  | {
      readonly ok: false;
      readonly reason: SteamCollectionRefusal;
      /** A collection of the asked name is in the library all the same. */
      readonly named?: true;
    };

/** The games an update sends, against the collection as it was read. */
export interface UpdateAsked {
  readonly add: readonly number[];
  readonly remove: readonly number[];
  /** The collection's games when the change was planned. */
  readonly held: readonly number[];
  readonly scope: CopyScope;
}

export interface SteamCollections {
  /** What the place offers now; undefined when it cannot tell. */
  report(): SteamCollectionsReport | undefined;
  /** Whether the place makes dynamic collections now. */
  makesDynamic(): boolean;
  /** Reads the signed-in account's links; the listeners hear them arrive. */
  load(): Promise<void>;
  /** The signed-in account's links by shelf id; undefined until they are read. */
  links(): Links | undefined;
  /** Hears the links arrive and change, and each answer of Steam to a change asked here; the
   *  result stops listening. */
  subscribe(listener: () => void): () => void;
  /** Makes a static collection of the games and links the shelf to it. */
  create(
    shelf: string,
    name: string,
    copy: { readonly games: readonly number[]; readonly scope: CopyScope },
  ): Promise<ChangeOutcome>;
  /** Makes a dynamic collection of the filter and links the shelf to it. */
  createDynamic(shelf: string, name: string, filter: SteamCollectionFilter): Promise<ChangeOutcome>;
  /** Puts games into the shelf's static collection, then takes games out. */
  update(shelf: string, asked: UpdateAsked): Promise<ChangeOutcome>;
  /** Renames the shelf's static collection. */
  rename(shelf: string, name: string): Promise<ChangeOutcome>;
  /** Forgets the link; the collection stays in Steam. */
  unlink(shelf: string): Promise<void>;
  /** Deletes the shelf's static collection from Steam and forgets the link. */
  delete(shelf: string): Promise<ChangeOutcome>;
}

type Sent =
  | { readonly ok: true; readonly moved: readonly number[]; readonly left: number }
  | { readonly ok: false; readonly reason: SteamCollectionRefusal };

const refused = (reason: SteamCollectionRefusal): ChangeOutcome => ({ ok: false, reason });

const leftOf = (answer: SteamCollectionChange): readonly number[] =>
  answer.ok && answer.result === "partial" ? answer.left : [];

const outcomeOf = (answer: SteamCollectionChange): ChangeOutcome =>
  answer.ok ? { ok: true, left: leftOf(answer).length } : refused(answer.reason);

function without(ids: readonly number[], gone: readonly number[]): number[] {
  const out = new Set(gone);
  return ids.filter((id) => !out.has(id));
}

// A member that throws counts as a change Steam did not confirm.
const ask = (change: () => Promise<SteamCollectionChange>): Promise<SteamCollectionChange> =>
  Promise.resolve()
    .then(change)
    .catch(() => ({ ok: false, reason: "failed" }));

// One of the two calls of an update; with no game it asks nothing.
async function send(
  ids: readonly number[],
  call: (ids: readonly number[]) => Promise<SteamCollectionChange>,
): Promise<Sent> {
  if (ids.length === 0) return { ok: true, moved: [], left: 0 };
  const answer = await ask(() => call(ids));
  if (!answer.ok) return answer;
  const left = leftOf(answer);
  return { ok: true, moved: without(ids, left), left: left.length };
}

// Games go in, then games come out. A refusal of the first stops before the second, and the link
// keeps what each call moved.
async function applyUpdate(
  port: SteamCollectionsPort,
  link: CollectionLink,
  asked: UpdateAsked,
  keep: (written: readonly number[]) => Promise<unknown>,
): Promise<ChangeOutcome> {
  const held = new Set(asked.held);
  const added = await send(asked.add, (ids) => port.add(link.id, ids));
  if (!added.ok) return refused(added.reason);
  const written = [...link.written.filter((id) => held.has(id)), ...added.moved];
  await keep(written);
  const removed = await send(asked.remove, (ids) => port.remove(link.id, ids));
  if (!removed.ok) return refused(removed.reason);
  await keep(without(written, removed.moved));
  return { ok: true, left: added.left + removed.left };
}

const linkedOutcome = (left: number, kept: boolean): ChangeOutcome =>
  kept ? { ok: true, left } : { ok: true, left, unkept: true };

function safely<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** The feature over the place's port and this device's record. */
export function steamCollections(deps: CollectionsDeps): SteamCollections {
  const { port, library } = deps;
  const book = linkBook(deps.storage);
  const listeners = new Set<() => void>();
  let read: { readonly account: string; readonly links: Links } | undefined;

  function tell() {
    for (const listener of [...listeners]) listener();
  }

  function show(account: string, links: Links) {
    read = { account, links };
    tell();
  }

  // Steam gives no notice of its own after a change, so each answer tells whoever shows the
  // library to read it again.
  const answered = (outcome: Promise<ChangeOutcome>) => outcome.finally(tell);

  async function put(account: string, shelf: string, link: CollectionLink | undefined) {
    const { [shelf]: _earlier, ...others } = await book.read(account);
    const next = link ? { ...others, [shelf]: link } : others;
    const kept = await book.write(account, next);
    show(account, next);
    return kept;
  }

  async function linked(shelf: string) {
    const account = deps.account();
    const link = account ? linkOf(await book.read(account), shelf) : undefined;
    return account && link ? { account, link } : undefined;
  }

  const inLibrary = (name: string) =>
    nameTaken(
      name,
      (library?.collections() ?? []).map((c) => c.name),
    );

  const unmade = (reason: SteamCollectionRefusal, name: string): ChangeOutcome =>
    reason === "failed" && inLibrary(name) ? { ok: false, reason, named: true } : refused(reason);

  async function make(
    shelf: string,
    name: string,
    change: () => Promise<SteamCollectionChange>,
    made: (left: readonly number[]) => Omit<CollectionLink, "id" | "at">,
  ): Promise<ChangeOutcome> {
    const account = deps.account();
    if (!account) return refused("account-changed");
    const answer = await ask(change);
    if (!answer.ok) return unmade(answer.reason, name);
    const left = leftOf(answer);
    const kept = await put(account, shelf, { ...made(left), id: answer.id, at: deps.now() });
    return linkedOutcome(left.length, kept);
  }

  // The shelf's collection when it is one to change from here: Steam alone fills and changes a
  // dynamic one.
  async function changeable(shelf: string) {
    const at = await linked(shelf);
    if (!at) return "not-found";
    return at.link.kind === "dynamic" ? "dynamic" : at;
  }

  async function update(shelf: string, asked: UpdateAsked): Promise<ChangeOutcome> {
    const at = await changeable(shelf);
    if (typeof at === "string") return refused(at);
    const { account, link } = at;
    return applyUpdate(port, link, asked, (written) =>
      put(account, shelf, { ...link, scope: asked.scope, written, at: deps.now() }),
    );
  }

  async function rename(shelf: string, name: string): Promise<ChangeOutcome> {
    const at = await changeable(shelf);
    if (typeof at === "string") return refused(at);
    return outcomeOf(await ask(() => port.rename(at.link.id, name)));
  }

  async function remove(shelf: string): Promise<ChangeOutcome> {
    const at = await changeable(shelf);
    if (typeof at === "string") return refused(at);
    const answer = await ask(() => port.delete(at.link.id));
    if (answer.ok) await put(at.account, shelf, undefined);
    return outcomeOf(answer);
  }

  const dynamic = (name: string, filter: SteamCollectionFilter) =>
    port.createDynamic?.(name, filter) ??
    Promise.resolve<SteamCollectionChange>({ ok: false, reason: "not-offered" });

  function makesDynamic() {
    const report = safely(() => port.report());
    const made = report?.confirmedDynamic === true && report.createDynamic === true;
    return made && port.createDynamic !== undefined;
  }

  return {
    report: () => safely(() => port.report()),
    makesDynamic,
    async load() {
      const account = deps.account();
      if (!account) return;
      const links = await book.read(account);
      if (deps.account() === account) show(account, links);
    },
    links: () => (read?.account === deps.account() ? read?.links : undefined),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    create: (shelf, name, { games, scope }) =>
      answered(
        make(
          shelf,
          name,
          () => port.create(name, games),
          (left) => ({ kind: "static", scope, written: without(games, left) }),
        ),
      ),
    createDynamic: (shelf, name, filter) =>
      answered(
        make(
          shelf,
          name,
          () => dynamic(name, filter),
          () => ({ kind: "dynamic", scope: "all", written: [], filter }),
        ),
      ),
    update: (shelf, asked) => answered(update(shelf, asked)),
    rename: (shelf, name) => answered(rename(shelf, name)),
    async unlink(shelf) {
      const account = deps.account();
      if (account) await put(account, shelf, undefined);
    },
    delete: (shelf) => answered(remove(shelf)),
  };
}
