// The rule lists' rules: the kinds in their categories with the defaults a new rule takes and the
// choices each option offers, and the edits a list takes. A kind and its inverse are one rule with
// `not` set or not.

type Doc = Record<string, unknown>;

/** A rule as a list stores it: its kind, its options and, for an inverse, `not`. */
export type Rule = { readonly kind: string } & Doc;

export interface RuleList {
  readonly mode: "any" | "all";
  readonly rules: readonly Rule[];
}

export interface RuleKind {
  readonly kind: string;
  readonly defaults?: Doc;
  /** The kind has an inverse, picked beside it. */
  readonly inverse?: boolean;
}

export interface RuleCategory {
  readonly id: string;
  readonly kinds: readonly RuleKind[];
}

export const RULE_CATEGORIES: readonly RuleCategory[] = [
  {
    id: "time",
    kinds: [
      { kind: "timeWindow", defaults: { start: 9, end: 17 } },
      { kind: "timeOfDayPeriod", defaults: { period: "evening" } },
      { kind: "dayOfWeek", defaults: { days: [] } },
      { kind: "weekend", defaults: { value: "weekend" } },
      { kind: "season", defaults: { season: "summer" } },
      { kind: "holiday", defaults: { ranges: [{ start: "12-20", end: "12-31" }] } },
    ],
  },
  {
    id: "session",
    kinds: [
      { kind: "lastGameSource", inverse: true },
      { kind: "gameRunning", inverse: true },
    ],
  },
  {
    id: "power",
    kinds: [
      { kind: "battery", defaults: { below: 20 } },
      { kind: "charging", inverse: true },
    ],
  },
  {
    id: "connectivity",
    kinds: [
      { kind: "offline", inverse: true },
      { kind: "libraryAvailable", defaults: { category: "external" }, inverse: true },
    ],
  },
  {
    id: "display",
    kinds: [
      { kind: "externalDisplay", inverse: true },
      { kind: "docked", inverse: true },
      { kind: "ultrawide", inverse: true },
      { kind: "resolution", defaults: { minWidth: 1920 } },
    ],
  },
  {
    id: "perf",
    kinds: [
      { kind: "highCpu", defaults: { above: 80 }, inverse: true },
      { kind: "lowMemory", defaults: { below: 15 }, inverse: true },
      { kind: "lowFrameBudget", defaults: { belowFps: 45 }, inverse: true },
      { kind: "lowStorage", defaults: { below: 10 }, inverse: true },
    ],
  },
  {
    id: "peripherals",
    kinds: [
      { kind: "controllerConnected", inverse: true },
      { kind: "headphonesConnected", inverse: true },
      { kind: "bluetoothConnected", inverse: true },
    ],
  },
  {
    id: "device",
    kinds: [
      { kind: "device", defaults: { value: "deck" } },
      { kind: "inputMode", defaults: { value: "pointer" } },
    ],
  },
];

const NAMED = new Set(RULE_CATEGORIES.flatMap((c) => c.kinds.map((k) => k.kind)));

/** Whether the screens have a name for the kind; another shows as it is stored. */
export const isNamedKind = (kind: string) => NAMED.has(kind);

export const HOURS = Array.from({ length: 24 }, (_, h) => h);
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export const BATTERY_LEVELS = [10, 15, 20, 25, 30, 40, 50];
export const CPU_LEVELS = [50, 60, 70, 80, 90];
export const MEMORY_LEVELS = [5, 10, 15, 20, 25, 30];
export const FPS_LEVELS = [30, 40, 45, 50, 60];
export const STORAGE_LEVELS = [5, 10, 15, 20, 25];
export const RESOLUTIONS: readonly (readonly [number, string])[] = [
  [1280, "HD"],
  [1600, "HD+"],
  [1920, "Full HD"],
  [2560, "QHD"],
  [3440, "UW"],
  [3840, "4K"],
];
export const PERIODS = ["morning", "afternoon", "evening", "night"];
export const SEASONS = ["spring", "summer", "autumn", "winter"];
export const DEVICE_KINDS = ["deck", "machine", "frame", "desktop", "handheld-arm", "unknown"];
export const INPUT_MODES = ["gamepad", "pointer"];
export const LIBRARY_KINDS = ["internal", "external", "network"];

/** The list as a stored value reads: none and malformed as an empty list joined by any. */
export function ruleList(value: unknown): RuleList {
  const v = value as Partial<RuleList> | undefined;
  return v && Array.isArray(v.rules)
    ? { mode: v.mode === "all" ? "all" : "any", rules: v.rules as Rule[] }
    : { mode: "any", rules: [] };
}

/** What a list stores: none without rules. */
const stored = (mode: RuleList["mode"], rules: readonly Rule[]): RuleList | undefined =>
  rules.length > 0 ? { mode, rules: [...rules] } : undefined;

export const withRules = (list: RuleList, rules: readonly Rule[]) => stored(list.mode, rules);

/** Adds a kind with its defaults; nothing when the list already holds it. */
export function addRule(list: RuleList, kind: RuleKind): RuleList | undefined {
  if (list.rules.some((r) => r.kind === kind.kind)) return stored(list.mode, list.rules);
  return stored(list.mode, [...list.rules, { kind: kind.kind, ...(kind.defaults ?? {}) }]);
}

/** The kind or its inverse: added with its defaults, or the one in the list flipped. */
export function pickPolarity(list: RuleList, kind: RuleKind, not: boolean): RuleList | undefined {
  const at = list.rules.findIndex((r) => r.kind === kind.kind);
  if (at < 0) {
    const rule: Rule = { kind: kind.kind, ...(kind.defaults ?? {}), ...(not ? { not: true } : {}) };
    return stored(list.mode, [...list.rules, rule]);
  }
  return stored(
    list.mode,
    list.rules.map((r, i) => {
      if (i !== at) return r;
      const { not: _drop, ...rest } = r;
      return (not ? { ...rest, not: true } : rest) as Rule;
    }),
  );
}

/** The two presets of the time category, each replacing the list. */
export const PRESETS = {
  evenings: { mode: "any", rules: [{ kind: "timeWindow", start: 18, end: 23 }] },
  weekends: { mode: "any", rules: [{ kind: "dayOfWeek", days: [0, 6] }] },
} as const satisfies Record<string, RuleList>;

/** A day of the year as a holiday range stores it, `MM-DD`. */
export const monthDay = (month: number, day: number) =>
  `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The month (0) or the day (1) of a stored `MM-DD`, 1 when unreadable. */
export const partOf = (value: unknown, part: 0 | 1) =>
  Number(String(value || "01-01").split("-")[part]) || 1;
