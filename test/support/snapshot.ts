// The reference world as the built-in providers would give it: the library of
// `inputs/library.json` and the device records, as official fields of a snapshot.
import type { Cell, Definitions, FieldType, ItemId, Snapshot } from "@santojon/resolver";
import { engineType } from "../../src/broker/catalog";
import { OFFICIAL_ALIASES } from "../../src/providers/definitions";
import { GAME_FIELDS } from "../../src/providers/game";
import { ROLES } from "../../src/shelves/gather";
import {
  type DeviceRecords,
  folderOf,
  storeTagsOf,
  type World,
  type WorldApp,
} from "../../src/reference";
import { fixture } from "./reference";

const KIND: Record<string, string> = { music: "soundtrack" };

// The catalog's own types, so the snapshot holds every official field the aliases read.
export const FIELDS: Record<string, FieldType> = Object.fromEntries(
  GAME_FIELDS.map((f) => [f.id, engineType(f)] as const),
);

/** The official filter types and sort keys, as the `game` provider declares them. */
export const OFFICIAL: Definitions = {
  filters: Object.fromEntries(
    OFFICIAL_ALIASES.flatMap((a) => ("filterType" in a ? [[a.filterType, a] as const] : [])),
  ),
  sorts: Object.fromEntries(
    OFFICIAL_ALIASES.flatMap((a) => ("sortKey" in a ? [[a.sortKey, a] as const] : [])),
  ),
};

const time = (iso: unknown) => (typeof iso === "string" ? Date.parse(iso) : undefined);

function values(a: WorldApp, lib: World, records: DeviceRecords): Record<string, unknown> {
  const id = String(a.appId);
  const shortcut = a.kind === "shortcut";
  const price = records.storage["ds-price-cache-v1"]?.[id]?.data;
  return {
    "game.appId": a.appId,
    "game.name": a.name,
    "game.sortName": a.sortAs ?? a.name,
    // A shortcut counts as installed when it takes space on the disk.
    "game.installed":
      shortcut && a.installed === undefined ? (a.sizeOnDiskBytes ?? 0) > 0 : a.installed === true,
    "game.installedElsewhere": a.installedRemote === true,
    "game.favorite": a.favorite === true,
    "game.hidden": a.hidden === true,
    "game.nonSteam": shortcut,
    "game.updatePending": a.updatePending === true,
    "game.cloudSaves": a.cloudAvailable === true,
    "game.availableHere": a.availableOnPlatform,
    "game.friendsPlayedRecently": lib.friends.playedRecently.includes(a.appId),
    "game.kind": KIND[a.kind ?? ""] ?? a.kind ?? "game",
    "game.deckCompatibility": a.deckCompatibility ?? "unknown",
    "game.steamosCompatibility": a.steamosCompatibility ?? "unknown",
    "game.machineCompatibility": a.machineCompatibility ?? "unknown",
    "game.frameCompatibility": a.frameCompatibility ?? "unknown",
    "game.deviceCompatibility": a.deckCompatibility ?? "unknown",
    "game.controllerSupport": a.controllerSupport,
    "game.storage": folderOf(a).storage,
    "game.libraryFolder": folderOf(a).libraryFolder,
    "game.streamed": lib.streamed.includes(a.appId),
    "game.storeTags": storeTagsOf(a, lib),
    "game.playtime": a.playtimeMinutes ?? 0,
    "game.playtimeTwoWeeks": a.playtimeTwoWeeksMinutes ?? 0,
    "game.lastPlayed": time(a.lastPlayed),
    "game.purchaseDate": time(a.purchasedAt),
    "game.recentActivity": time(a.recentActivityAt),
    "game.added": time(a.purchasedAt) ?? time(a.addedAt),
    "game.releaseDate": time(a.releaseDate),
    "game.sizeOnDisk": a.sizeOnDiskBytes === undefined ? undefined : a.sizeOnDiskBytes / 1_048_576,
    "game.metacritic": a.metacritic,
    "game.reviewPercent": a.reviewPercent,
    "game.achievementPercent": undefined,
    "game.friendsPlayingNow": lib.friends.playingNow[id] ?? 0,
    "game.friendsTrend": (lib.friends.playingNow[id] ?? 0) * 10,
    "game.pricesKnown": records.storage["ds-price-cache-v1"] ? true : undefined,
    "game.price": price && !price.unpriced ? price.price / 100 : undefined,
    "game.discount": price && !price.unpriced ? (price.discount ?? 0) : undefined,
    "game.developers": a.developer ? [a.developer] : undefined,
    "game.publishers": a.publisher ? [a.publisher] : undefined,
    "game.collections": lib.collections.filter((c) => c.appIds.includes(a.appId)).map((c) => c.id),
    "game.storeCategories": undefined,
    "game.customTags": records.storage["ds-custom-tags-v1"]?.[id] ?? [],
    "game.launcherTags": lib.shortcutTags[id] ?? [],
  };
}

export type { DeviceRecords, World, WorldApp };

export const library = (): World => fixture<World>("inputs/library.json");
export const deviceRecords = (): DeviceRecords =>
  fixture<DeviceRecords>("inputs/device-records.json");

/** The reference world's snapshot, with a case's own records over the device's (a null one
 *  removed); a value the world does not give is an unknown cell. */
export function referenceSnapshot(
  without: readonly string[] = [],
  own: Record<string, unknown> = {},
): Snapshot {
  const lib = library();
  const records = deviceRecords();
  for (const [key, value] of Object.entries(own)) {
    if (value === null) delete records.storage[key];
    else records.storage[key] = value;
  }
  const cells = new Map<string, Map<ItemId, Cell>>();
  const fields = Object.fromEntries(Object.entries(FIELDS).filter(([f]) => !without.includes(f)));
  for (const field of Object.keys(fields)) cells.set(field, new Map());
  for (const app of lib.apps) {
    for (const [field, value] of Object.entries(values(app, lib, records))) {
      cells
        .get(field)
        ?.set(
          app.appId,
          value === undefined ? { state: "unknown" } : { state: "known", value: value as never },
        );
    }
  }
  return { items: lib.apps.map((a) => a.appId), fields, cells, roles: ROLES };
}

/** 2026-10-15T15:00:00Z, the reference clock, in UTC. */
export const REFERENCE_CLOCK = { now: Date.parse("2026-10-15T15:00:00Z"), offsetMinutes: 0 };
