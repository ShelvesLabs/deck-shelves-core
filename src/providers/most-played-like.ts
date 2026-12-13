// Games like the ones played most lately: those barely played that hold the play modes the most
// played share. The play modes are the client's store categories, never a genre or a tag.
import type { Clock, ItemId, Snapshot } from "@santojon/resolver";

export const LIKE_DEFAULTS = {
  topGames: 5,
  lookbackDays: 180,
  maxPlaytimeMinutes: 120,
  minShared: 2,
};

type Params = Readonly<Record<string, number>>;

// Single-player and multiplayer; PvP, online, LAN and shared-screen PvP; co-op, online, LAN and
// shared-screen co-op; MMO; cross-platform multiplayer.
const PLAY_MODES: ReadonlySet<string> = new Set([
  "2",
  "1",
  "49",
  "36",
  "47",
  "37",
  "9",
  "38",
  "48",
  "39",
  "20",
  "27",
]);
const RATINGS = ["unknown", "unsupported", "playable", "verified"];
const DAY_MS = 86_400_000;
// With fewer most played, two of them sharing a mode says little.
const FEWEST_TOP = 3;

/** A game the recipe gives, and the most played game it is most like. */
export interface Liked {
  readonly id: ItemId;
  readonly like: ItemId;
}

function known(snapshot: Snapshot, field: string, app: ItemId) {
  const cell = snapshot.cells.get(field)?.get(app);
  return cell && (cell.state === "known" || cell.state === "stale") ? cell.value : undefined;
}

function reading(snapshot: Snapshot) {
  const num = (field: string) => (app: ItemId) => {
    const v = known(snapshot, field, app);
    return typeof v === "number" ? v : 0;
  };
  const text = (field: string) => (app: ItemId) => {
    const v = known(snapshot, field, app);
    return typeof v === "string" ? v : undefined;
  };
  const modes = (app: ItemId) => {
    const v = known(snapshot, "game.storeCategoryIds", app);
    return new Set((Array.isArray(v) ? v : []).map(String).filter((id) => PLAY_MODES.has(id)));
  };
  return {
    playtime: num("game.playtime"),
    lastPlayed: num("game.lastPlayed"),
    deck: (app: ItemId) =>
      Math.max(0, RATINGS.indexOf(text("game.deviceCompatibility")(app) ?? "")),
    name: (app: ItemId) => text("game.sortName")(app) ?? text("game.name")(app) ?? "",
    kind: text("game.kind"),
    modes,
  };
}

type Reading = ReturnType<typeof reading>;

const param = (params: Params, key: keyof typeof LIKE_DEFAULTS) => {
  const given = params[key];
  return typeof given === "number" && Number.isFinite(given) ? given : LIKE_DEFAULTS[key];
};

// The most playtime first, among the games played within the lookback.
function mostPlayed(apps: readonly ItemId[], r: Reading, clock: Clock, params: Params) {
  const since = clock.now - param(params, "lookbackDays") * DAY_MS;
  return apps
    .filter((app) => r.playtime(app) > 0 && r.lastPlayed(app) > since)
    .sort((a, b) => r.playtime(b) - r.playtime(a))
    .slice(0, Math.max(0, param(params, "topGames")));
}

// The play modes at least two of the most played hold.
function profileOf(top: readonly ItemId[], r: Reading): Set<string> {
  const counts = new Map<string, number>();
  for (const mode of top.flatMap((app) => [...r.modes(app)]))
    counts.set(mode, (counts.get(mode) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= 2).map(([mode]) => mode));
}

const sharedWith = (modes: ReadonlySet<string>, other: ReadonlySet<string>) =>
  [...modes].filter((mode) => other.has(mode)).length;

// The most played game sharing the most of the profile's modes with the app, the most played
// first on a tie.
function likest(modes: ReadonlySet<string>, top: readonly ItemId[], r: Reading): ItemId {
  let best = top[0] as ItemId;
  let most = -1;
  for (const app of top) {
    const shared = sharedWith(modes, r.modes(app));
    if (shared > most) [best, most] = [app, shared];
  }
  return best;
}

const isGame = (r: Reading) => (app: ItemId) => {
  const kind = r.kind(app);
  return kind === undefined || kind === "game";
};

/** The games like the most played, the most shared modes first, then by compatibility and name. */
export function mostPlayedLike(
  snapshot: Snapshot,
  apps: readonly ItemId[],
  clock: Clock,
  params: Params,
): Liked[] {
  const r = reading(snapshot);
  const top = mostPlayed(apps, r, clock, params);
  if (top.length < FEWEST_TOP) return [];
  const profile = profileOf(top, r);
  const among = new Set(top);
  const shares = (app: ItemId) => sharedWith(profile, r.modes(app));
  const fits = (app: ItemId) =>
    !among.has(app) &&
    isGame(r)(app) &&
    r.playtime(app) < param(params, "maxPlaytimeMinutes") &&
    shares(app) >= param(params, "minShared");
  return apps
    .filter(fits)
    .sort(
      (a, b) =>
        shares(b) - shares(a) || r.deck(b) - r.deck(a) || r.name(a).localeCompare(r.name(b)),
    )
    .map((id) => ({
      id,
      like: likest(new Set([...r.modes(id)].filter((m) => profile.has(m))), top, r),
    }));
}
