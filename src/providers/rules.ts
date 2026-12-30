// The official visibility and trigger rule kinds, as the `device` provider's aliases: each one data
// over the clock and the device fields, read with the rule's own fields. Where the 3.x line let a
// reading it lacked pass, so the rule never hid a shelf on a guess, the alias says so with
// `ifUnknown`; a trigger counts such a rule only on the evidence the alias names.
import type {
  AliasClockCondition,
  AliasCondition,
  AliasFieldCondition,
  RuleAlias,
} from "@deck-shelves/api";

type Field = AliasFieldCondition;

const PASSES: AliasCondition = { match: "all", conditions: [] };
const FAILS: AliasCondition = { match: "any", conditions: [] };

const all = (...conditions: AliasCondition[]): AliasCondition => ({ match: "all", conditions });
const is = (name: string, value: boolean, ifUnknown: boolean): Field => ({
  field: `device.${name}`,
  operator: "equals",
  value,
  ifUnknown,
});
const known = (name: string): Field => ({ field: `device.${name}`, operator: "isKnown" });
const unlessMissing = (option: string, then: AliasCondition): AliasCondition => ({
  option,
  ifMissing: PASSES,
  otherwise: then,
});
const unlessBlank = (
  option: string,
  then: AliasCondition,
  blank: AliasCondition = PASSES,
): AliasCondition => ({
  option,
  ifMissing: blank,
  ifEmpty: blank,
  otherwise: then,
});
const hours = (first: number, last: number): AliasClockCondition => ({
  clock: "hour",
  operator: "within",
  value: [first, last],
});
const weekdays = (value: AliasClockCondition["value"]): AliasClockCondition => ({
  clock: "weekday",
  operator: "isAnyOf",
  value,
});
const months = (...value: number[]): AliasClockCondition => ({
  clock: "month",
  operator: "isAnyOf",
  value,
});
const atLeast = (name: string, option: string, fallback: number): AliasCondition => ({
  field: `device.${name}`,
  operator: "greaterThanOrEqual",
  value: { option, default: fallback },
  ifUnknown: true,
});
// The same name in either hemisphere, six months apart.
const season = (north: number[], south: number[]): AliasCondition => ({
  option: "hemisphere",
  cases: { south: months(...south) },
  otherwise: months(...north),
});
const oneOf = (name: string, fallback: string, unknownAs: string): Field => ({
  field: `device.${name}`,
  operator: "isAnyOf",
  value: { option: "value", default: fallback },
  matchCase: true,
  unknownAs,
});
const mounted = (name: string, option: string, fallback: string): Field => ({
  field: `device.${name}`,
  operator: "has",
  value: { option, default: fallback },
  matchCase: true,
  ifUnknown: true,
});

const rule = (ruleKind: string, condition: AliasCondition, evidence?: AliasCondition): RuleAlias =>
  evidence ? { ruleKind, condition, evidence } : { ruleKind, condition };

export const RULE_ALIASES: readonly RuleAlias[] = [
  rule(
    "timeWindow",
    all(
      unlessMissing("days", weekdays({ option: "days" })),
      unlessMissing(
        "start",
        unlessMissing("end", {
          clock: "hour",
          operator: "within",
          value: [
            { option: "start", default: 0 },
            { option: "end", default: 0 },
          ],
        }),
      ),
    ),
  ),
  rule("dayOfWeek", unlessMissing("days", weekdays({ option: "days" }))),
  rule("weekend", {
    option: "value",
    cases: { weekday: weekdays([1, 2, 3, 4, 5]) },
    otherwise: weekdays([0, 6]),
  }),
  rule("timeOfDayPeriod", {
    option: "period",
    cases: {
      morning: hours(5, 12),
      afternoon: hours(12, 17),
      evening: hours(17, 21),
      night: hours(21, 5),
    },
    otherwise: PASSES,
  }),
  rule(
    "season",
    unlessBlank("season", {
      option: "season",
      cases: {
        spring: season([3, 4, 5], [9, 10, 11]),
        summer: season([6, 7, 8], [12, 1, 2]),
        autumn: season([9, 10, 11], [3, 4, 5]),
        winter: season([12, 1, 2], [6, 7, 8]),
        false: PASSES,
        "0": PASSES,
      },
      otherwise: FAILS,
    }),
  ),
  rule(
    "holiday",
    unlessBlank("ranges", {
      match: "any",
      conditions: {
        option: "ranges",
        each: { clock: "day", operator: "within", value: [{ member: "start" }, { member: "end" }] },
      },
    }),
  ),
  rule("lastGameSource", {
    option: "value",
    cases: { nonSteam: is("lastGameNonSteam", true, true) },
    otherwise: is("lastGameNonSteam", false, true),
  }),
  rule("gameRunning", is("gameRunning", true, false)),
  rule(
    "battery",
    all(
      is("discharging", true, false),
      { field: "device.batteryLevel", operator: "greaterThan", value: 0, ifUnknown: false },
      {
        field: "device.batteryLevel",
        operator: "lessThanOrEqual",
        value: { option: "below", default: 20 },
        ifUnknown: false,
      },
    ),
  ),
  rule("charging", is("charging", true, false)),
  rule("offline", is("offlineMode", true, false)),
  rule("controllerConnected", is("externalController", true, false)),
  rule(
    "libraryAvailable",
    unlessBlank(
      "libraryId",
      mounted("mountedLibraries", "libraryId", ""),
      mounted("mountedLibraryCategories", "category", "external"),
    ),
  ),
  rule("device", oneOf("kind", "deck", "unknown")),
  rule("inputMode", oneOf("inputMode", "pointer", "gamepad")),
  rule("externalDisplay", is("externalDisplay", true, true), known("externalDisplay")),
  rule("resolution", unlessMissing("minWidth", atLeast("screenWidth", "minWidth", 0))),
  rule("ultrawide", {
    field: "device.aspectRatio",
    operator: "greaterThanOrEqual",
    value: 2,
    ifUnknown: true,
  }),
  rule("highCpu", atLeast("cpuPercent", "above", 80), is("performanceRead", true, false)),
  rule(
    "lowMemory",
    {
      field: "device.memoryAvailablePercent",
      operator: "lessThanOrEqual",
      value: { option: "below", default: 15 },
      ifUnknown: true,
    },
    is("performanceRead", true, false),
  ),
  rule(
    "lowFrameBudget",
    {
      field: "device.framesPerSecond",
      operator: "lessThan",
      value: { option: "belowFps", default: 45 },
      ifUnknown: true,
    },
    known("framesPerSecond"),
  ),
  rule(
    "bluetoothConnected",
    unlessBlank("mac", {
      field: "device.bluetoothConnected",
      operator: "has",
      value: { option: "mac", default: "" },
      ifUnknown: true,
    }),
    unlessBlank("mac", known("bluetoothConnected"), FAILS),
  ),
  rule("headphonesConnected", is("headphones", true, true), known("headphones")),
  // A dock both drives a screen and powers the device.
  rule(
    "docked",
    all(is("externalDisplay", true, false), is("charging", true, false)),
    known("externalDisplay"),
  ),
  rule(
    "lowStorage",
    {
      field: "device.storageFreePercent",
      operator: "lessThanOrEqual",
      value: { option: "below", default: 10 },
      ifUnknown: false,
    },
    known("storageFreePercent"),
  ),
];

export const OFFICIAL_RULE_KINDS: readonly string[] = RULE_ALIASES.map((a) => a.ruleKind);
