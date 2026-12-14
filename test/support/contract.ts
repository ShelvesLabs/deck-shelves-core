// A world whose `game` provider gives the values of the game criteria's contract fixture: each game
// as the Library port lists it, with the friends' activity, the collections, the prices and the
// rating for this device's family beside it.
import type { ContractFixture, ContractGame } from "@open-gaming-tools/game-criteria/contract";
import type { FriendsActivity, LibraryApp, LibraryList } from "../../src/ports";
import type { Price } from "../../src/providers/game";

type Values = ContractGame["values"];

const MIB = 1_048_576;

// The fields the port gives as they are, by the member that gives each.
const MEMBERS: Readonly<Record<string, keyof LibraryApp>> = {
  "game.sortName": "sortAs",
  "game.installed": "installed",
  "game.installedElsewhere": "installedElsewhere",
  "game.favorite": "favorite",
  "game.hidden": "hidden",
  "game.updatePending": "updatePending",
  "game.cloudSaves": "cloudSaves",
  "game.familyShared": "familyShared",
  "game.owned": "owned",
  "game.availableHere": "availableHere",
  "game.streamed": "streamed",
  "game.kind": "kind",
  "game.deckCompatibility": "deckCompatibility",
  "game.steamosCompatibility": "steamosCompatibility",
  "game.machineCompatibility": "machineCompatibility",
  "game.frameCompatibility": "frameCompatibility",
  "game.controllerSupport": "controllerSupport",
  "game.vr": "vr",
  "game.storage": "storage",
  "game.libraryFolder": "libraryFolder",
  "game.playtime": "playtimeMinutes",
  "game.playtimeTwoWeeks": "playtimeTwoWeeksMinutes",
  "game.lastPlayed": "lastPlayed",
  "game.purchaseDate": "purchased",
  "game.recentActivity": "recentActivity",
  "game.added": "added",
  "game.releaseDate": "released",
  "game.metacritic": "metacritic",
  "game.reviewPercent": "reviewPercent",
  "game.achievementPercent": "achievementPercent",
  "game.achievementsUnlocked": "achievementsUnlocked",
  "game.genres": "genres",
  "game.storeCategories": "storeCategories",
  "game.storeCategoryIds": "storeCategoryIds",
  "game.storeTags": "storeTags",
  "game.playModes": "playModes",
  "game.franchise": "franchise",
  "game.launcher": "launcher",
  "game.developers": "developers",
  "game.publishers": "publishers",
  "game.displayStatus": "displayStatus",
  "game.launcherTags": "launcherTags",
};

const number = (value: Values[string]) => (typeof value === "number" ? value : undefined);
const text = (value: Values[string]) => (typeof value === "string" ? value : undefined);
const texts = (value: Values[string]) => (Array.isArray(value) ? value : []);

function app({ id, values }: ContractGame): LibraryApp {
  const own = Object.entries(MEMBERS).flatMap(([field, member]) =>
    values[field] === undefined ? [] : [[member, values[field]] as const],
  );
  const size = number(values["game.sizeOnDisk"]);
  return {
    ...Object.fromEntries(own),
    appId: id,
    name: text(values["game.name"]) ?? "",
    ...(size === undefined ? {} : { sizeOnDiskBytes: size * MIB }),
  };
}

function friendsOf(games: readonly ContractGame[]): FriendsActivity {
  const by = <T>(read: (g: ContractGame) => T) =>
    Object.fromEntries(games.map((g) => [String(g.id), read(g)] as const));
  return {
    playingNow: by((g) => number(g.values["game.friendsPlayingNow"]) ?? 0),
    playedRecently: games.filter((g) => g.values["game.friendsPlayedRecently"]).map((g) => g.id),
    owners: by((g) => texts(g.values["game.friendOwners"])),
    lastPlayed: Object.fromEntries(
      games.flatMap((g) => {
        const time = number(g.values["game.friendsLastPlayed"]);
        return time === undefined ? [] : [[String(g.id), time] as const];
      }),
    ),
  };
}

function collectionsOf(games: readonly ContractGame[]): LibraryList[] {
  const ids = [...new Set(games.flatMap((g) => texts(g.values["game.collections"])))];
  return ids.map((id) => ({
    id,
    name: id,
    appIds: games.filter((g) => texts(g.values["game.collections"]).includes(id)).map((g) => g.id),
  }));
}

function priceOf(values: Values | undefined): Price | undefined {
  const price = number(values?.["game.price"]);
  if (price === undefined) return undefined;
  const originalPrice = number(values?.["game.originalPrice"]);
  const discount = number(values?.["game.discount"]);
  return { price, discount, ...(originalPrice === undefined ? {} : { originalPrice }) };
}

/** The fixture's library, and the core's sources that give the rest of its values. */
export function contractWorld(fixture: ContractFixture) {
  const values = new Map(fixture.games.map((g) => [g.id, g.values] as const));
  return {
    apps: fixture.games.map(app),
    collections: collectionsOf(fixture.games),
    friends: friendsOf(fixture.games),
    prices: (appId: number) => priceOf(values.get(appId)),
    ratingHere: (a: LibraryApp) => text(values.get(a.appId)?.["game.deviceCompatibility"]),
  };
}
