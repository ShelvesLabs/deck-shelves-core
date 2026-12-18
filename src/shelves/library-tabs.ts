// The client's own library tabs as conditions on the official fields, for a place that does not
// list them: each keeps the games the client's tab shows, as far as the fields tell.
import type { Condition } from "@santojon/resolver";

const field = (id: string, operator: string, value?: unknown): Condition =>
  value === undefined ? { field: id, operator } : { field: id, operator, value };

const not = (condition: Condition): Condition => ({ ...condition, negate: true });

const kindIn = (kinds: readonly string[]): Condition => ({
  match: "any",
  conditions: [field("game.kind", "isAnyOf", kinds), field("game.kind", "isUnknown")],
});

const all = (...conditions: Condition[]): Condition => ({ match: "all", conditions });

const STEAM_GAME = all(field("game.nonSteam", "equals", false), kindIn(["game"]));

const steamGames = (condition: Condition): Condition => all(condition, STEAM_GAME);

// The client counts demos and betas as games, and its device and controller tabs also hold the
// shortcuts it rated.
const CLIENT_GAMES = ["game", "demo", "beta"];
const clientGames = (condition: Condition): Condition =>
  all(condition, field("game.nonSteam", "equals", false), kindIn(CLIENT_GAMES));
const ratedKinds = (condition: Condition): Condition =>
  all(condition, kindIn([...CLIENT_GAMES, "shortcut"]));

const rated = (rating: string, level: string) => ratedKinds(field(rating, "isAnyOf", [level]));

// The client's tabs for a kind of controller hold the games with one of its store categories.
const withCategories = (ids: readonly string[]) =>
  ratedKinds({ ...field("game.storeCategoryIds", "hasAnyOf", ids), ifUnknown: false });

// Installed here or on another of the account's computers, unless the account cannot play it now.
const READY_TO_PLAY = clientGames(
  all(
    {
      match: "any",
      conditions: [
        field("game.installed", "equals", true),
        { ...field("game.installedElsewhere", "equals", true), ifUnknown: false },
      ],
    },
    not({ ...field("game.statusGroups", "hasAnyOf", ["unavailable"]), unknownAs: [] }),
  ),
);

const STEAMOS_COMPATIBLE = "playable";
const FULL_OR_PARTIAL_CONTROLLER = ["28", "18"];
const DUALSHOCK = ["55"];
const DUALSENSE = ["57"];

const CLIENT_TABS: Readonly<Record<string, Condition | null>> = {
  all: null,
  all_games: null,
  allgames: null,
  favorites: field("game.favorite", "equals", true),
  hidden: field("game.hidden", "equals", true),
  nonsteam: field("game.nonSteam", "equals", true),
  epic: field("game.nonSteam", "equals", true),
  gog: field("game.nonSteam", "equals", true),
  installed: steamGames(field("game.installed", "equals", true)),
  great_on_deck: steamGames(field("game.installed", "equals", true)),
  ready_to_play: READY_TO_PLAY,
  soundtracks: field("game.kind", "isAnyOf", ["soundtrack"]),
  great_on_machine: rated("game.machineCompatibility", "verified"),
  great_on_frame: rated("game.frameCompatibility", "verified"),
  steamos_compatible: rated("game.steamosCompatibility", STEAMOS_COMPATIBLE),
  controller_friendly: withCategories(FULL_OR_PARTIAL_CONTROLLER),
  dualshock: withCategories(DUALSHOCK),
  dualsense: withCategories(DUALSENSE),
};

/** The key a stored tab names a client's tab by: its last path segment, lower case, `_` between
 *  words. */
export const tabKey = (tab: string) =>
  (tab.startsWith("/") ? (tab.split("/").pop() ?? tab) : tab)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** The rule of the client's tab a stored tab names: `null` for every game, none for a tab that is
 *  not one of the client's. */
export function clientTab(tab: string): Condition | null | undefined {
  const key = tabKey(tab);
  return Object.hasOwn(CLIENT_TABS, key) ? CLIENT_TABS[key] : undefined;
}
