// The wishlist and store sources, registered through the public calls as any plugin's source:
// the online feature's ids less the games the user owns, when the shelf or the settings ask.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import type { LibraryApp, LibraryPort } from "../ports";
import { ONLINE_SOURCES, type Online, type OnlineSource } from "./online";
import type { KeptIds } from "./records";

/** The owned-games options: the settings' and the source's own. */
export interface OwnedOptions {
  readonly onlineHideOwnedGames?: unknown;
  readonly onlineHideOwnedNonSteam?: unknown;
  readonly onlineHideOwnedNonSteamCloud?: unknown;
}

interface Hide {
  readonly owned: boolean;
  readonly nonSteam: boolean;
  readonly streamed: boolean;
}

const on = (value: unknown) => value === true;

// The source's own cloud option wins when it sets one.
const cloudOf = (global: OwnedOptions | undefined, own: Readonly<Record<string, unknown>>) =>
  own.hideOwnedNonSteamCloud === undefined
    ? on(global?.onlineHideOwnedNonSteamCloud)
    : on(own.hideOwnedNonSteamCloud);

export function hideOf(
  global: OwnedOptions | undefined,
  own: Readonly<Record<string, unknown>> = {},
): Hide {
  const excluded = on(own.excludeOwned);
  const globally = on(global?.onlineHideOwnedGames);
  const nonSteam =
    (globally && on(global?.onlineHideOwnedNonSteam)) || (excluded && on(own.excludeOwnedNonSteam));
  return { owned: globally || excluded, nonSteam, streamed: nonSteam && cloudOf(global, own) };
}

const counts = (app: LibraryApp, hide: Hide) =>
  app.kind !== "shortcut" || (hide.nonSteam && (app.streamed !== true || hide.streamed));

/** The ids less the library's games the options hide. */
export function withoutOwned(
  ids: readonly number[],
  apps: readonly LibraryApp[],
  hide: Hide,
): readonly number[] {
  if (!hide.owned) return ids;
  const owned = new Set(apps.filter((a) => counts(a, hide)).map((a) => a.appId));
  return ids.filter((id) => !owned.has(id));
}

const NAMES: Readonly<Record<string, string>> = { wishlist: "Wishlist", store: "Store" };

interface OnlineParts {
  readonly online: Online | undefined;
  readonly library: LibraryPort;
  readonly document: () => OwnedOptions | undefined;
}

type Params = Readonly<Record<string, unknown>>;

const shownOf = (ids: readonly number[], s: OnlineParts, params?: Params) =>
  withoutOwned(ids, s.library.apps(), hideOf(s.document(), params));

/** Reads what a source has kept, less the owned games its options hide. */
export function keptSources(s: OnlineParts) {
  const { online } = s;
  if (!online) return undefined;
  return async (kind: OnlineSource, params?: Params): Promise<KeptIds> => {
    const found = await online.kept(kind);
    return { ...found, ids: shownOf(found.ids, s, params) };
  };
}

export function registerOnlineSources(api: DeckShelvesPublicAPI, s: OnlineParts): void {
  const online = s.online;
  if (!online) return;
  for (const id of ONLINE_SOURCES) {
    api.registerContextAwareShelfSource({
      id,
      displayName: NAMES[id],
      // Every id, past the limit: the shelf's child filter and sort apply to all of them first.
      async resolve(_limit, params) {
        return [...shownOf(await online.source(id), s, params)];
      },
    });
  }
}
