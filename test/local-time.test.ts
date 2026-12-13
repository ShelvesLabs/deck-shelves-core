import { describe, expect, it } from "vitest";
import {
  dayStart,
  localClock,
  localDay,
  localNow,
  nextMidnight,
  zoneName,
} from "../src/local-time";

const HOUR = 3_600_000;
const at = (text: string) => Date.parse(text);

// New York leaves standard time at 2:00 on 14 March 2027 and comes back at 2:00 on 7 November.
const newYork = { now: () => at("2027-03-14T05:00:00Z"), timeZoneName: () => "America/New_York" };

// The same place with no zone name: only its offset at each instant.
const nyOffset = (instant: number) => (instant >= at("2027-03-14T07:00:00Z") ? -240 : -300);

describe("the local time", () => {
  it("follows the named zone across a change of time", () => {
    const clock = localClock(newYork);
    expect(dayStart(clock, "2027-03-14")).toBe(at("2027-03-14T05:00:00Z"));
    expect(nextMidnight(clock, at("2027-03-14T06:30:00Z"))).toBe(at("2027-03-15T04:00:00Z"));
    expect(dayStart(clock, "2027-03-15") - dayStart(clock, "2027-03-14")).toBe(23 * HOUR);
  });

  it("follows the offset the place gives at each instant when it names no zone", () => {
    const clock = localClock({ now: () => 0, offsetMinutes: nyOffset });
    expect(localDay(clock, at("2027-03-14T04:30:00Z"))).toBe("2027-03-13");
    expect(nextMidnight(clock, at("2027-03-14T06:30:00Z"))).toBe(at("2027-03-15T04:00:00Z"));
    const unknown = localClock({
      now: () => 0,
      timeZoneName: () => "Nowhere/Land",
      offsetMinutes: () => 540,
    });
    expect(localDay(unknown, at("2027-12-23T16:00:00Z"))).toBe("2027-12-24");
  });

  it("falls back on the device's own offset, never on UTC", () => {
    const clock = localClock({ now: () => 0 });
    for (const instant of [at("2027-01-15T12:00:00Z"), at("2027-07-15T12:00:00Z")])
      expect(clock.offsetMinutes(instant)).toBe(-new Date(instant).getTimezoneOffset() || 0);
    const now = at("2027-07-15T12:00:00Z");
    expect(
      localNow({
        clock: { now: () => now, offsetMinutes: () => 330 },
        timers: { set: () => () => {} },
      }),
    ).toEqual({
      now,
      offsetMinutes: 330,
    });
  });

  it("names the zone of a period query, or the local offset as a fixed zone", () => {
    expect(zoneName(newYork, 0)).toBe("America/New_York");
    const offset = (minutes: number) => zoneName({ now: () => 0, offsetMinutes: () => minutes }, 0);
    expect([0, -180, 540, 345, -570].map(offset)).toEqual([
      "Etc/GMT",
      "Etc/GMT+3",
      "Etc/GMT-9",
      "+05:45",
      "-09:30",
    ]);
    for (const zone of ["Etc/GMT+3", "+05:45"])
      expect(() => new Intl.DateTimeFormat("en", { timeZone: zone })).not.toThrow();
  });
});
