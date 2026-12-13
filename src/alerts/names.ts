// The names an alert keeps for its baseline's games, so a game gone from the library and never seen
// by the store is still told by its name.
import type { Kept } from "./changes";
import { ALERT_LIMIT } from "./requests";

const NAME_LENGTH = 128;

/** A game's name as the library or the store knows it now. */
export type Known = (appId: number) => string | undefined;

/** A game's name: the one known now, else the one the alert kept, else its id. */
export function namerOf(known: Known, kept: Kept | undefined): (appId: number) => string {
  const names = new Map(kept?.names);
  return (appId) => known(appId) ?? names.get(appId) ?? `App ${appId}`;
}

/** The names to keep for a baseline: known now or kept before, at most one per game a check reads,
 *  each cut at 128 characters. */
export function baselineNames(baseline: readonly number[], known: Known, before: Kept | undefined) {
  const names = new Map(before?.names);
  const named = baseline.flatMap((appId) => {
    const name = known(appId) ?? names.get(appId);
    return name ? [[appId, name.slice(0, NAME_LENGTH)] as const] : [];
  });
  return named.slice(0, ALERT_LIMIT);
}
