// A world whose `game` provider gives the values of the game criteria's contract fixture: each game
// as the Library port lists it, with the friends' activity, the collections, the prices, the
// languages and the rating for this device's family beside it.
import { PLATFORM_LANGUAGES } from "@open-gaming-tools/game-criteria";
import type { ContractFixture, ContractGame } from "@open-gaming-tools/game-criteria/contract";
import type {
  AppLanguages,
  FriendsActivity,
  LanguageLists,
  LibraryApp,
  LibraryList,
} from "../../src/ports";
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

// The platform's summary: the languages it speaks for among those the game comes in.
function summaryOf(values: Values | undefined): string[] | undefined {
  const spoken = texts(values?.["game.languages"]).filter((id) => PLATFORM_LANGUAGES.includes(id));
  return spoken.length > 0 ? spoken : undefined;
}

const KINDS = ["interface", "audio", "subtitle"] as const;

// The store's lists, when the fixture gives the game any; a kind it leaves out lists nothing.
function listsOf(values: Values | undefined): LanguageLists | undefined {
  const [inInterface, audio, subtitles] = KINDS.map((kind) => values?.[`game.${kind}Languages`]);
  if (!inInterface && !audio && !subtitles) return undefined;
  return {
    at: 0,
    complete: values?.["game.interfaceLanguagesComplete"] === true,
    interface: texts(inInterface),
    audio: texts(audio),
    subtitles: texts(subtitles),
  };
}

/** The fixture's library, and the core's sources that give the rest of its values. */
export function contractWorld(fixture: ContractFixture) {
  const values = new Map(fixture.games.map((g) => [g.id, g.values] as const));
  const languages: AppLanguages = {
    of: (appId) => summaryOf(values.get(appId)),
    lists: async () => {},
  };
  return {
    apps: fixture.games.map(app),
    collections: collectionsOf(fixture.games),
    friends: friendsOf(fixture.games),
    languages,
    languageLists: (appId: number) => listsOf(values.get(appId)),
    prices: (appId: number) => priceOf(values.get(appId)),
    ratingHere: (a: LibraryApp) => text(values.get(a.appId)?.["game.deviceCompatibility"]),
  };
}
