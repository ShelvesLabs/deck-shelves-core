// The years each game was launched in, as the launch records hold them: read again with the
// account's records, and the year of each launch added as it happens.
import type { Clock, Data } from "@shelveslabs/data";
import { localDay, queryRange } from "@shelveslabs/data/history";
import { LAUNCHES } from "./datasets";
import { itemsOf } from "./reads";

const yearOf = (clock: Clock, at: number) => Number(localDay(clock, at).slice(0, 4));

const span = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

// The games of the year's launch records, from every source, as the recap counts them.
async function launchedIn(o: Reading, account: string, year: number) {
  const range = { from: `${year}-01-01`, to: `${year + 1}-01-01` };
  const read = await queryRange(o.data, LAUNCHES, { account, range, metrics: o.metrics });
  return [...new Set(itemsOf(read).flatMap((r) => (r.entity ? [Number(r.entity)] : [])))];
}

function addTo(years: Map<number, Set<string>>, appId: number, year: string): boolean {
  const held = years.get(appId) ?? new Set<string>();
  if (held.has(year)) return false;
  years.set(appId, held.add(year));
  return true;
}

function byApp(found: readonly (readonly [number, readonly number[]])[]) {
  const years = new Map<number, Set<string>>();
  for (const [year, apps] of found) for (const appId of apps) addTo(years, appId, String(year));
  return years;
}

interface Reading {
  readonly data: Data;
  readonly metrics: readonly string[];
}

export function launchYears(data: Data, clock: Clock, metrics: readonly string[]) {
  let years: Map<number, Set<string>> | undefined;
  return {
    /** Reads every year from the account's first launch, `first`, to this one. */
    async load(account: string, first: number | undefined) {
      const now = yearOf(clock, clock.now());
      const from = first === undefined ? now + 1 : yearOf(clock, first);
      const found = await Promise.all(
        span(from, now).map(
          async (year) => [year, await launchedIn({ data, metrics }, account, year)] as const,
        ),
      );
      years = byApp(found);
    },
    /** A launch now; true when it is the game's first of the year. */
    launched: (appId: number) =>
      years !== undefined && addTo(years, appId, String(yearOf(clock, clock.now()))),
    /** The years of the game's launches, none for a game never launched; unknown until read. */
    of: (appId: number): readonly string[] | undefined =>
      years && [...(years.get(appId) ?? [])].sort(),
  };
}
