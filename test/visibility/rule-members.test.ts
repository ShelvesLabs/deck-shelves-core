// A plugin's rule kinds with the optional members of a stored option: read trimmed, only as a
// number or without the members its table does not name, as the filter types read them.
import type {
  AliasCondition,
  AliasOption,
  DataProviderDescriptor,
  RuleAlias,
} from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import type { DeviceReadings } from "../../src/ports";
import { DEVICE_FIELDS } from "../../src/providers/device";
import { liveRules } from "../support/rules";

// A Thursday.
const NOW = Date.parse("2026-10-15T15:00:00Z");
const READINGS: DeviceReadings = { kind: "deck", batteryLevel: 30, discharging: true };
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const device = (ruleKind: string, value: AliasOption): RuleAlias => ({
  ruleKind,
  condition: {
    field: "mirror.kind",
    operator: "isAnyOf",
    value,
    matchCase: true,
    unknownAs: "unknown",
  } as AliasCondition,
});
const battery = (ruleKind: string, value: AliasOption): RuleAlias => ({
  ruleKind,
  condition: {
    match: "all",
    conditions: [
      { field: "mirror.discharging", operator: "equals", value: true, ifUnknown: false },
      { field: "mirror.batteryLevel", operator: "greaterThan", value: 0, ifUnknown: false },
      { field: "mirror.batteryLevel", operator: "lessThanOrEqual", value, ifUnknown: false },
    ],
  },
});
const days = (ruleKind: string, value: AliasOption): RuleAlias => ({
  ruleKind,
  condition: { clock: "weekday", operator: "isAnyOf", value },
});

// The device provider's values under the plugin's own field ids, with the plugin's rule kinds.
async function start(aliases: RuleAlias[]) {
  const live = await liveRules(READINGS, { now: NOW });
  const official = live.core.registry.find<DataProviderDescriptor>(
    "dataProvider",
    "device",
  )?.descriptor;
  if (!official) throw new Error("no device provider");
  live.core.runtime.global.api.registerDataProvider({
    id: "mirror",
    displayName: "Mirror",
    fields: DEVICE_FIELDS.map((f) => ({ ...f, id: f.id.replace("device.", "mirror.") })),
    aliases,
    async resolve(query, signal) {
      const fields = query.fields.map((f) => f.replace("mirror.", "device."));
      const answer = await official.resolve({ ...query, fields }, signal);
      return JSON.parse(JSON.stringify(answer).replaceAll('"device.', '"mirror.'));
    },
  });
  await live.env.advance(0);
  const holds = (rule: Record<string, unknown>) => live.rules.holds({ rules: [rule] });
  return { live, holds };
}

describe("a plugin's rule members", () => {
  it("trims a stored text before reading it", async () => {
    const { live, holds } = await start([
      device("mirror.device", { option: "value", default: "deck", trim: true }),
      device("mirror.untrimmed", { option: "value", default: "deck" }),
    ]);
    expect(holds({ kind: "mirror.device", value: " deck\n" })).toBe(true);
    expect(holds({ kind: "mirror.device", value: " machine " })).toBe(
      holds({ kind: "device", value: "machine" }),
    );
    expect(holds({ kind: "device", value: "machine" })).toBe(false);
    expect(holds({ kind: "mirror.untrimmed", value: " deck\n" })).toBe(false);
    await live.core.teardown();
  });

  it("reads numeric text as another kind than a number when only a stored number is one", async () => {
    const { live, holds } = await start([
      battery("mirror.battery", { option: "below", default: 20, strictNumbers: true }),
      battery("mirror.loose", { option: "below", default: 20 }),
    ]);
    expect(holds({ kind: "mirror.battery", below: "50" })).toBe(
      holds({ kind: "battery", below: 20 }),
    );
    expect(holds({ kind: "battery", below: 20 })).toBe(false);
    expect(holds({ kind: "mirror.battery", below: 50 })).toBe(true);
    expect(holds({ kind: "mirror.loose", below: "50" })).toBe(true);
    await live.core.teardown();
  });

  it("leaves out the members its table does not name, and none left is unreadable", async () => {
    const { live, holds } = await start([
      days("mirror.days", { option: "days", map: DAYS, dropUnmapped: true }),
      days("mirror.strict", { option: "days", map: DAYS }),
    ]);
    const monday = { days: ["mon", "nonsense"] };
    expect(holds({ kind: "mirror.days", ...monday })).toBe(false);
    expect(holds({ kind: "dayOfWeek", days: [1] })).toBe(false);
    expect(holds({ kind: "mirror.days", days: ["thu", "nonsense"] })).toBe(true);
    // A rule its kind cannot read never hides a shelf, nor counts as a trigger.
    expect(holds({ kind: "mirror.strict", ...monday })).toBe(true);
    expect(holds({ kind: "mirror.days", days: ["nonsense"] })).toBe(true);
    expect(live.rules.triggers({ rules: [{ kind: "mirror.days", days: ["nonsense"] }] })).toBe(
      false,
    );
    await live.core.teardown();
  });

  it("judges as the official kinds do, with every member at once, among official rules", async () => {
    const { live } = await start([
      days("mirror.days", { option: "days", map: DAYS, trim: true, dropUnmapped: true }),
      battery("mirror.battery", { option: "below", default: 20, strictNumbers: true }),
    ]);
    const tree = (dayRule: object, batteryRule: object, mode: string) => ({
      mode,
      rules: [dayRule, batteryRule, { kind: "device", value: "deck" }],
    });
    const thursday = [" thu", "fri\n", "nonsense"];
    const cases = [
      [{ days: thursday }, { below: 50 }, { days: [4, 5] }, { below: 50 }],
      [{ days: [" mon"] }, { below: "50" }, { days: [1] }, { below: 20 }],
      [
        { days: thursday, not: true },
        { below: 10, not: true },
        { days: [4, 5], not: true },
        { below: 10, not: true },
      ],
    ];
    const times = [NOW, NOW + 86_400_000, NOW + 4 * 86_400_000];
    const judged = (t: object) =>
      times.map((at) => [
        live.rules.holds(t, at),
        live.rules.triggers(t, at),
        live.rules.nextChange(t, at),
      ]);
    for (const [pluginDays, pluginBattery, officialDays, officialBattery] of cases)
      for (const mode of ["all", "any"]) {
        const plugin = tree(
          { kind: "mirror.days", ...pluginDays },
          { kind: "mirror.battery", ...pluginBattery },
          mode,
        );
        const builtIn = tree(
          { kind: "dayOfWeek", ...officialDays },
          { kind: "battery", ...officialBattery },
          mode,
        );
        expect(judged(plugin), JSON.stringify(plugin)).toEqual(judged(builtIn));
      }
    expect(
      live.rules.holds(
        tree({ kind: "dayOfWeek", days: [4] }, { kind: "battery", below: 50 }, "all"),
      ),
    ).toBe(true);
    await live.core.teardown();
  });
});
