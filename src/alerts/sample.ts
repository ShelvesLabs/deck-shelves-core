// Invented alerts in every state, the shelves and filters they follow, a short history and three
// toasts, for the developer's preview and the development builds' fixtures. The games and names are made up.
import type { AlertState } from "./alerts";
import type { HistoryEntry } from "./records";
import type { AlertToast } from "./telling";

type Doc = Record<string, unknown>;

const MINUTE = 60_000;
const installed = { type: "filter", filter: { condition: { filter: "installed" } } };
const notInstalled = {
  type: "filter",
  filter: { condition: { filter: "installed", negate: true } },
};

const SHELVES: readonly Doc[] = [
  { id: "sample-installed", title: "Ready to play", enabled: true, source: installed, limit: 20 },
  { id: "sample-waiting", title: "Not installed", enabled: true, source: notInstalled, limit: 20 },
  { id: "sample-everything", title: "Whole library", enabled: true, source: installed, limit: 50 },
];
const SMART: readonly Doc[] = [
  { id: "sample-quick", title: "Quick play", enabled: true, mode: "quick_play" },
];
const FILTERS: readonly Doc[] = [
  { id: "sample-wishlist", name: "Wishlist at 75 % off", group: { mode: "all", conditions: [] } },
];

const alert = (id: string, name: string, kind: string, target: string, more: Doc = {}) => ({
  id: `sample-${id}`,
  name,
  enabled: true,
  leaving: false,
  target: { kind, id: target },
  ...more,
});

const ALERTS: readonly Doc[] = [
  alert("checked", "Ready to play", "shelf", "sample-installed", { leaving: true }),
  alert("waiting", "New downloads", "shelf", "sample-waiting"),
  alert("behind", "Quick play picks", "smartShelf", "sample-quick"),
  alert("online", "Wishlist at 75 % off", "savedFilter", "sample-wishlist"),
  alert("too-many", "Whole library", "shelf", "sample-everything"),
  alert("unavailable", "Store prices", "savedFilter", "sample-wishlist"),
  alert("missing", "An old shelf", "shelf", "sample-gone"),
  alert("off", "Turned off", "shelf", "sample-installed", { enabled: false }),
];

/** The settings shown, with the sample shelves, filters and alerts in place of the user's. */
export const withSampleAlerts = (doc: Doc): Doc => ({
  ...doc,
  alertsEnabled: true,
  shelves: SHELVES,
  smartShelves: SMART,
  savedFilters: FILTERS,
  savedSmartFilters: [],
  alerts: ALERTS,
});

/** Each sample alert's state, as the tab shows it; "stopped" and "off" follow the switches. */
export function sampleStates(now: number): ReadonlyMap<string, AlertState> {
  return new Map<string, AlertState>([
    ["sample-checked", { kind: "checked", at: now - 2 * MINUTE }],
    ["sample-behind", { kind: "behind" }],
    ["sample-online", { kind: "needs_online" }],
    ["sample-too-many", { kind: "too_many" }],
    ["sample-unavailable", { kind: "unavailable", state: "offline" }],
    ["sample-missing", { kind: "target_missing" }],
  ]);
}

const games = (...names: string[]) => names.map((name, i) => ({ appId: 910_001 + i, name }));

const FIVE = [
  "Moss Valley",
  "Night Courier",
  "Starfall Tactics",
  "Pocket Raceway",
  "Hollow Lantern",
];

export function sampleHistory(now: number): HistoryEntry[] {
  const entry = (minutes: number, alertId: string, name: string, kind: "entry" | "exit") => ({
    at: now - minutes * MINUTE,
    alert: `sample-${alertId}`,
    name,
    kind,
  });
  return [
    { ...entry(5, "checked", "Ready to play", "entry"), count: 5, games: games(...FIVE) },
    { ...entry(5, "checked", "Ready to play", "exit"), count: 1, games: games("Sunpatch Farm") },
    {
      ...entry(120, "online", "Wishlist at 75 % off", "entry"),
      count: 1,
      games: games("Hollow Lantern"),
    },
    {
      ...entry(1500, "behind", "Quick play picks", "entry"),
      count: 2,
      games: games("Night Courier", "Pixel Garden"),
    },
  ];
}

/** One toast each: a single game, entries and an exit, and one that counts the alerts left out. */
export const SAMPLE_TOASTS: Readonly<Record<"single" | "both" | "grouped", AlertToast>> = {
  single: {
    alert: "sample-online",
    name: "Wishlist at 75 % off",
    entries: ["Hollow Lantern"],
    exits: [],
    more: 0,
  },
  both: {
    alert: "sample-checked",
    name: "Ready to play",
    entries: FIVE,
    exits: ["Sunpatch Farm"],
    more: 0,
  },
  grouped: {
    alert: "sample-behind",
    name: "Quick play picks",
    entries: ["Night Courier", "Pixel Garden"],
    exits: [],
    more: 3,
  },
};
