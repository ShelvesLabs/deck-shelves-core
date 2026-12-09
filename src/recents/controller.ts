// Fills the Home's recents row with the first shelf the user can see. It holds the row's slot
// while the plugin is on with "Hide recent games", provides the shelf's games from memory, paces
// its render requests around the user's moves in the row, and goes quiet when the row cannot be
// filled or another plugin holds it. A failure the place reports turns it off until Retry.
import type { Result } from "@santojon/resolver";
import type {
  AppEventsPort,
  EnvironmentPort,
  LibraryPort,
  RecentsContent,
  RecentsPort,
  RecentsStatus,
} from "../ports";
import type { DocumentSource } from "../public-api/reads";
import { isOnlineSource } from "../settings/sources";
import type { FieldsInUse } from "../shelves/fields-in-use";
import type { ShelfResolver } from "../shelves/resolve";
import type { Visibility } from "../visibility/visibility";
import type { Stored } from "../settings/values";

const RETRIES = 2;
const RETRY_MS = 1_200;
const APP_CHANGES_MS = 1_500;
const FOCUS_PAUSE_MS = 2_000;
const RESUME_MS = 2_000;
const START_TRIES_MS = [300, 1_000, 2_500, 5_000, 10_000, 20_000, 40_000, 80_000];
const LATER_TRIES_MS = 90_000;
const SHOWN_KINDS = new Set(["game", "software", "shortcut"]);
// The row's place among the shelves on show, apart from the shelves' own ids.
const ON_SHOW = "\u0000recents";

export interface RecentsFailures {
  report(failed: boolean, detail?: string): void;
  failed(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface RecentsOptions {
  readonly port?: RecentsPort;
  readonly document: DocumentSource;
  readonly rules: Pick<Visibility, "holds" | "shows" | "subscribe">;
  readonly resolver: ShelfResolver;
  readonly library: LibraryPort;
  readonly appEvents?: AppEventsPort;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  readonly failures: RecentsFailures;
  /** Hears a shelf's refresh, by its id. */
  readonly refreshes?: (listener: (shelfId: string) => void) => () => void;
  /** Hears what the shelf the row shows reads, as a shelf on show. */
  readonly fieldsInUse?: Pick<FieldsInUse, "show" | "hide">;
}

export interface Recents {
  /** Whether the row shows a shelf now. */
  inUse(): boolean;
  /** The shelf the row shows while in use. */
  shelf(): string | undefined;
  /** The game ≡ on the row opens: the last tile focused, or the row's first. */
  menuApp(): number | undefined;
  /** The promoted shelf's title, as the row shows it. */
  title(): string;
  /** The games the row shows while in use. */
  games(): readonly number[];
  /** The shelf the row shows or would show, also while it is unavailable or taken. */
  wouldShow(): Record<string, unknown> | undefined;
  /** Whether "Use shelf as Recents" is asked for and the place cannot give the row; a row another
   *  party holds is not. */
  blocked(): boolean;
  subscribe(listener: () => void): () => void;
  stop(): void;
}

const primary = (sort: unknown) => (Array.isArray(sort) ? sort[0] : sort);

/** The row's own request: a manual shelf stands on its base, a reverse needs a sort, and no shelf
 *  option removes same-name games. */
export function rowRequest(shelf: Stored): { draft: Stored; manual: boolean } {
  const manual = primary(shelf.sort) === "manual";
  const limit = typeof shelf.limit === "number" ? shelf.limit : 20;
  const order = Array.isArray(shelf.manualOrder) ? shelf.manualOrder.length : 0;
  const base = shelf.manualBaseSort ?? "alphabetical";
  const source =
    manual && shelf.source?.type === "filter"
      ? { ...shelf.source, filter: { ...shelf.source.filter, sort: base } }
      : shelf.source;
  const sort = manual ? base : shelf.sort;
  const reverse = manual ? shelf.manualBaseSortReverse : shelf.sortReverse;
  const draft: Stored = {
    ...shelf,
    source,
    sort,
    sortReverse: sort === undefined ? undefined : reverse,
    limit: manual ? limit + order : limit,
    manualOrder: undefined,
    hiddenAppIds: undefined,
    dedupeByExactName: false,
  };
  return { draft, manual };
}

/** The drag-ordered games first, then the rest of the source, then the ones it does not cover;
 *  the shelf's hidden games left out of the ordered ones. */
export function withManualOrder(ids: readonly number[], order: unknown, hidden: unknown): number[] {
  if (!Array.isArray(order) || order.length === 0) return [...ids];
  const hide = new Set(Array.isArray(hidden) ? hidden : []);
  const present = new Set(ids);
  const placed: number[] = [];
  const outside: number[] = [];
  const seen = new Set<number>();
  for (const id of order as number[]) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (hide.has(id)) continue;
    (present.has(id) ? placed : outside).push(id);
  }
  return [...placed, ...ids.filter((id) => !seen.has(id)), ...outside];
}

// What a change to the promoted shelf must resolve again for.
function keyOf(shelf: Stored): string {
  const order = Array.isArray(shelf.manualOrder) ? shelf.manualOrder : [];
  return JSON.stringify([
    shelf.id,
    shelf.source,
    shelf.limit ?? 20,
    shelf.sort ?? null,
    shelf.sortReverse ?? null,
    shelf.manualBaseSort ?? null,
    shelf.manualBaseSortReverse ?? null,
    `${order.length}:${order[0] ?? ""}:${order.at(-1) ?? ""}`,
  ]);
}

export function recentsController(o: RecentsOptions): Recents {
  const { port, environment, library } = o;
  const listeners = new Set<() => void>();
  const stops: (() => void)[] = [];
  const timers = new Set<() => void>();
  let stopped = false;
  let unavailable = !port;
  // The claim itself was refused: the slot cannot be had in this activation.
  let refused = false;
  let taken = false;
  let granted = false;
  let endProvision: (() => void) | undefined;
  let applied = false;
  let games: readonly number[] | undefined;
  let gamesShelf: string | undefined;
  let gamesSmart = false;
  let title = "";
  let resolvedKey = "";
  let resolving: { key: string; cancelled: boolean } | undefined;
  let retryOf: { id: string; count: number } | undefined;
  let focused: number | undefined;
  let lastFocusAt = Number.NEGATIVE_INFINITY;
  let renderWait: (() => void) | undefined;
  let appChanges: (() => void) | undefined;
  let told = "";

  const doc = () => o.document.current() as Stored;
  const tell = () => {
    const now = `${inUse()}:${gamesShelf ?? ""}:${title}:${blocked()}`;
    if (now === told) return;
    told = now;
    for (const listener of [...listeners]) listener();
  };
  const later = (ms: number, run: () => void) => {
    const cancel = environment.timers.set(ms, () => {
      timers.delete(cancel);
      if (!stopped) run();
    });
    timers.add(cancel);
    return cancel;
  };

  const wantsSlot = () => doc().enabled === true && doc().hideRecents === true;
  const wantsRow = () =>
    wantsSlot() && doc().recentsReplaceSource === true && !o.failures.failed() && !unavailable;

  function eligible(): Stored[] {
    const d = doc();
    const shelves = ((d.shelves ?? []) as Stored[]).filter(
      (s) =>
        s.enabled !== false &&
        s.hidden !== true &&
        !isOnlineSource(s.source) &&
        o.rules.holds(s.visibility),
    );
    const smart =
      d.smartShelvesEnabled === true
        ? ((d.smartShelves ?? []) as Stored[]).filter(
            (s) => s.enabled !== false && s.hidden !== true && o.rules.shows(s as never, false),
          )
        : [];
    return [...shelves, ...smart.map((s) => ({ ...s, smart: true }))];
  }
  const promoted = (): Stored | undefined => (wantsRow() ? eligible()[0] : undefined);
  const blocked = () =>
    !stopped &&
    wantsSlot() &&
    doc().recentsReplaceSource === true &&
    !o.failures.failed() &&
    unavailable;

  function inUse(): boolean {
    return (
      !stopped &&
      granted &&
      endProvision !== undefined &&
      applied &&
      !!games?.length &&
      promoted() !== undefined
    );
  }

  function requestRender() {
    if (!endProvision || stopped) return;
    const wait = lastFocusAt + FOCUS_PAUSE_MS - environment.clock.now();
    if (wait <= 0) {
      port?.requestRender();
      return;
    }
    renderWait ??= later(wait, () => {
      renderWait = undefined;
      requestRender();
    });
  }

  function dropGames() {
    const had = !!games?.length;
    games = undefined;
    gamesShelf = undefined;
    resolvedKey = "";
    if (resolving) resolving.cancelled = true;
    resolving = undefined;
    if (had) tell();
  }

  function gamesOf(result: Result, shelf: Stored, manual: boolean): number[] {
    const ids = manual
      ? withManualOrder(result.ids, shelf.manualOrder, shelf.hiddenAppIds)
      : [...result.ids];
    const apps = new Map(library.apps().map((a) => [a.appId, a]));
    const known = ids.filter((id) => apps.has(id));
    const shown = known.filter((id) => SHOWN_KINDS.has(String(apps.get(id)?.kind ?? "game")));
    return shown.length ? shown : known;
  }

  // A shelf whose provider left keeps the games the row shows: the request names a provider
  // nothing holds now, which says nothing about its games.
  const keptOnAbsence = (result: Result, shelf: Stored) =>
    result.state === "absent" && gamesShelf === shelf.id ? games : undefined;

  async function resolveShelf(shelf: Stored): Promise<readonly number[]> {
    o.fieldsInUse?.show(ON_SHOW, shelf, shelf.smart === true);
    const { draft, manual } = rowRequest(shelf);
    const result: Result = shelf.smart
      ? await o.resolver.resolveSmartShelf(draft)
      : await o.resolver.resolveShelf(draft);
    if (result.state === "error") throw new Error("the shelf did not resolve");
    return keptOnAbsence(result, shelf) ?? gamesOf(result, shelf, manual);
  }

  // The first eligible shelf's key holds while a later one fills the row in its place.
  function resolve(from = 0) {
    const list = eligible();
    const first = list[0];
    const shelf = list[from];
    if (!wantsRow() || !first || !library.loaded || stopped) return;
    if (!shelf) {
      const had = !!games?.length;
      games = [];
      gamesShelf = undefined;
      if (had) {
        tell();
        requestRender();
      }
      return;
    }
    const key = keyOf(first);
    if (from === 0 && (resolving?.key === key || (key === resolvedKey && games))) return;
    if (resolving) resolving.cancelled = true;
    const run = { key, cancelled: false };
    resolving = run;
    resolveShelf(shelf).then(
      (ids) => {
        if (run.cancelled || stopped) return;
        resolving = undefined;
        retryOf = undefined;
        if (ids.length === 0) {
          resolve(from + 1);
          return;
        }
        const changed =
          gamesShelf !== shelf.id ||
          games?.length !== ids.length ||
          ids.some((id, i) => games?.[i] !== id);
        games = ids;
        gamesShelf = String(shelf.id);
        gamesSmart = shelf.smart === true;
        title = typeof shelf.title === "string" ? shelf.title : title;
        resolvedKey = key;
        if (changed) {
          tell();
          requestRender();
        }
      },
      () => {
        if (run.cancelled || stopped) return;
        resolving = undefined;
        const held = retryOf;
        const count = held && held.id === shelf.id ? held.count + 1 : 1;
        if (count <= RETRIES) {
          retryOf = { id: String(shelf.id), count };
          later(RETRY_MS, () => resolve(from));
          return;
        }
        retryOf = undefined;
        resolve(from + 1);
      },
    );
  }

  const tryResolve = () => {
    if (!games?.length) resolve();
  };

  function onStatus(status: RecentsStatus) {
    if (stopped) return;
    if (status.kind === "applied") {
      if (applied) return;
      applied = true;
      tell();
    } else if (status.kind === "failed") {
      endRow();
      o.failures.report(true, status.detail);
    } else {
      if (status.kind === "unavailable") unavailable = true;
      else taken = true;
      endRow();
    }
  }

  function startRow() {
    if (!port || endProvision || !granted || taken || !wantsRow()) return;
    const answer = port.provide({
      content: (): RecentsContent | undefined => {
        const shelf = promoted();
        if (!shelf || !granted || !endProvision) return undefined;
        if (!games?.length) {
          void Promise.resolve().then(tryResolve);
          return undefined;
        }
        const highlight = (shelf.highlightFirst ||
          shelf.highlightAll ||
          doc().globalHighlightFirst ||
          doc().globalHighlightAll) as boolean;
        const limit = typeof shelf.limit === "number" ? shelf.limit : 20;
        return {
          appIds: games.slice(0, Math.max(1, limit)),
          title,
          largeFirstTile: highlight === true,
        };
      },
      onTileFocus(appId) {
        focused = appId;
        lastFocusAt = environment.clock.now();
      },
    });
    if (typeof answer !== "function") {
      if (answer === "taken") taken = true;
      else unavailable = true;
      tell();
      return;
    }
    endProvision = answer;
    applied = false;
    resolve();
  }

  function endRow() {
    const end = endProvision;
    o.fieldsInUse?.hide(ON_SHOW);
    endProvision = undefined;
    applied = false;
    renderWait?.();
    renderWait = undefined;
    end?.();
    dropGames();
    tell();
  }

  function claim() {
    if (!port || granted || refused || taken) return;
    const answer = port.claim();
    if (answer === true) granted = true;
    else if (answer === "taken") taken = true;
    else {
      refused = true;
      unavailable = true;
    }
  }

  function release() {
    endRow();
    if (!granted) return;
    granted = false;
    port?.holder.release();
  }

  // Each change of the settings, the failure or the holder settles what is held and provided.
  function settle() {
    if (stopped) return;
    if (!wantsSlot()) {
      release();
      return;
    }
    claim();
    if (!wantsRow() || !granted || taken) {
      endRow();
      return;
    }
    if (!endProvision) {
      startRow();
      return;
    }
    const first = eligible()[0];
    if (!first) {
      dropGames();
      requestRender();
    } else if (keyOf(first) !== resolvedKey || gamesShelf === undefined) {
      if (games !== undefined) dropGames();
      resolve();
    }
    tell();
  }

  if (port) {
    stops.push(
      port.statuses(onStatus),
      port.holder.subscribe(() => {
        const holder = port.holder.current();
        if (holder === "self") {
          // A provision refused before the place saw the grant can start now.
          if (taken) {
            taken = false;
            settle();
          }
          return;
        }
        if (granted) {
          granted = false;
          taken = true;
          endRow();
        }
        // Waiting for the slot: each change is a chance to take it.
        taken = false;
        settle();
      }),
      o.document.subscribe(settle),
      o.rules.subscribe(settle),
      o.failures.subscribe(settle),
      library.subscribe(() => {
        appChanges?.();
        appChanges = later(APP_CHANGES_MS, () => {
          appChanges = undefined;
          if (wantsRow() && endProvision) {
            resolvedKey = "";
            resolve();
          }
        });
      }),
    );
    if (o.refreshes)
      stops.push(
        o.refreshes((id) => {
          if (eligible()[0]?.id === id) {
            resolvedKey = "";
            resolve();
          }
        }),
      );
    if (o.appEvents)
      stops.push(
        o.appEvents.subscribe((event) => {
          if (event.kind !== "resume" || !endProvision) return;
          dropGames();
          later(RESUME_MS, tryResolve);
        }),
      );
    for (const ms of START_TRIES_MS) later(ms, tryResolve);
    const every = () => {
      tryResolve();
      later(LATER_TRIES_MS, every);
    };
    later(LATER_TRIES_MS, every);
    settle();
  }

  return {
    inUse,
    shelf: () => (inUse() && !gamesSmart ? gamesShelf : undefined),
    menuApp: () => focused ?? games?.[0],
    title: () => title,
    games: () => (inUse() ? (games ?? []) : []),
    wouldShow: () =>
      !stopped && wantsSlot() && doc().recentsReplaceSource === true && !o.failures.failed()
        ? eligible()[0]
        : undefined,
    blocked,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      if (stopped) return;
      release();
      stopped = true;
      for (const stop of stops.splice(0)) stop();
      for (const cancel of [...timers]) cancel();
      timers.clear();
      focused = undefined;
      listeners.clear();
    },
  };
}
