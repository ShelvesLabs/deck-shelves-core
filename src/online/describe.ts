// A game's descriptions for the screens: the one kept from an earlier answer, else the place's,
// else, with the online features on, the short one of its store details. The place may still be
// fetching its own, so the store's waits until the place has given none for a while since the game
// was first asked for, unless it gives none at all.
import type { AppDescriptions, LibraryPort } from "../ports";
import type { KeptDescriptions } from "./kept-descriptions";

const WAIT_MS = 5000;

export interface StoreDescriptions {
  /** The store's short description of a game; none while the feature is off. */
  shortDescription(appId: number): Promise<string | undefined>;
}

export function describer(
  library: LibraryPort | undefined,
  store: StoreDescriptions,
  now: () => number,
  kept?: KeptDescriptions,
): (appId: number) => Promise<AppDescriptions> {
  const own = library?.descriptions?.bind(library);
  const first = new Map<number, number>();
  const waited = (appId: number) => {
    if (!own) return true;
    if (!first.has(appId)) first.set(appId, now());
    return now() - (first.get(appId) as number) >= WAIT_MS;
  };
  const placeOf = async (appId: number): Promise<AppDescriptions> =>
    (await own?.(appId).catch(() => undefined)) ?? {};
  const fresh = async (appId: number): Promise<AppDescriptions> => {
    const given = await placeOf(appId);
    if (given.short || !waited(appId)) return given;
    const short = await store.shortDescription(appId);
    return short ? { ...given, short } : given;
  };
  return async (appId) => {
    const short = await kept?.get(appId);
    if (short) return { short };
    const found = await fresh(appId);
    if (found.short) kept?.keep(appId, found.short);
    return found;
  };
}
