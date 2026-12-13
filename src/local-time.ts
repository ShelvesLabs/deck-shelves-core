// The device's local time, which every day, hour, week, month, year, season and deadline the core
// counts follows. Instants stay absolute; only their reading is local.
import { type Clock, zoneClock } from "@shelveslabs/data";
import { localDay } from "@shelveslabs/data/history";
import type { EnvironmentPort } from "./ports";

export { localDay };

type PlaceClock = EnvironmentPort["clock"];

const MINUTE = 60_000;
const HOUR = 60;

/** The zone of an IANA name the platform knows. */
export function namedZone(name: string | undefined): Clock | undefined {
  if (!name) return undefined;
  try {
    return zoneClock(name);
  } catch {
    return undefined;
  }
}

// `|| 0` so a device on UTC reads 0, not -0.
const deviceOffset = (at: number) => -new Date(at).getTimezoneOffset() || 0;

/** The place's clock read locally: by its zone's offsets when it names a zone, else by the offset
 *  it gives, else by the device's own. */
export function localClock(clock: PlaceClock): Clock {
  const zone = namedZone(clock.timeZoneName?.());
  if (zone) return { ...zone, now: () => clock.now() };
  const given = clock.offsetMinutes;
  return { now: () => clock.now(), offsetMinutes: given ? (at) => given(at) : deviceOffset };
}

/** Now and the local offset now, as the shelves' rules read the time. */
export function localNow(environment: EnvironmentPort | undefined): {
  now: number;
  offsetMinutes: number;
} {
  if (!environment) return { now: Date.now(), offsetMinutes: deviceOffset(Date.now()) };
  const now = environment.clock.now();
  return { now, offsetMinutes: localClock(environment.clock).offsetMinutes(now) };
}

/** The instant a local day starts at. */
export function dayStart(clock: Clock, day: string): number {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  const guess = midnight - clock.offsetMinutes(midnight) * MINUTE;
  return midnight - clock.offsetMinutes(guess) * MINUTE;
}

const DAY = 1440 * MINUTE;

/** The day `days` before a `YYYY-MM-DD`, by the calendar. */
export const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);

/** The day after a `YYYY-MM-DD`, by the calendar. */
export const nextDay = (day: string): string => daysBefore(day, -1);

/** When the next local day starts, a change of time on the way included. */
export const nextMidnight = (clock: Clock, at: number): number =>
  dayStart(clock, nextDay(localDay(clock, at)));

const pad = (n: number) => String(n).padStart(2, "0");

const sign = (offset: number, ahead: string, behind: string) => (offset > 0 ? ahead : behind);

// `Etc/GMT∓h` reverses the sign, as that name has it; `±HH:MM` when not whole hours.
function offsetZone(offset: number): string {
  const size = Math.abs(offset);
  if (size === 0) return "Etc/GMT";
  if (size % HOUR === 0) return `Etc/GMT${sign(offset, "-", "+")}${size / HOUR}`;
  return `${sign(offset, "+", "-")}${pad(Math.floor(size / HOUR))}:${pad(size % HOUR)}`;
}

/** The zone a period query names: the place's IANA name, else the local offset as a fixed zone. */
export const zoneName = (clock: PlaceClock, at: number): string =>
  namedZone(clock.timeZoneName?.())?.timeZone ?? offsetZone(localClock(clock).offsetMinutes(at));
