// What one counted check of an alert finds against what it last accepted: the games that entered
// and left, never one whose data is not known yet, never one back within a day.

/** What an alert keeps between checks, on this device. */
export interface Kept {
  /** The set the alert last accepted. */
  readonly baseline: readonly number[];
  /** The games whose data was not known at the last counted check. */
  readonly undecided: readonly number[];
  /** The games that left, with when, for a day. */
  readonly exits: readonly (readonly [appId: number, at: number])[];
  readonly signature: string;
  /** The baseline's games by name, for one that leaves the library. */
  readonly names?: readonly (readonly [appId: number, name: string])[];
  /** The last check: when, how it came out and why. */
  readonly last?: { readonly at: number; readonly state: string; readonly reason?: string };
  /** The next check starts again from the set: too many undecided games, or enabled again. */
  readonly rebase?: boolean;
}

/** What a check read: the games of the set and those whose data is not known. */
export interface Seen {
  readonly set: readonly number[];
  readonly undecided: ReadonlySet<number>;
}

export interface Judged {
  readonly entries: readonly number[];
  readonly exits: readonly number[];
  readonly kept: Kept;
}

const MAX_UNDECIDED = 2_000;
const MAX_EXITS = 500;
const DAY = 86_400_000;

function keptOf(seen: Seen, baseline: ReadonlySet<number>, signature: string, now: number) {
  const undecided = [...seen.undecided];
  const decided = seen.set.filter((id) => !seen.undecided.has(id));
  const stay = [...baseline].filter((id) => seen.undecided.has(id));
  return {
    baseline: [...new Set([...decided, ...stay])],
    undecided: undecided.slice(0, MAX_UNDECIDED),
    signature,
    last: { at: now, state: "checked" },
    ...(undecided.length > MAX_UNDECIDED ? { rebase: true } : {}),
  };
}

/** A baseline check: the set becomes the baseline and nothing is told. */
export function baseline(seen: Seen, signature: string, now: number): Judged {
  return {
    entries: [],
    exits: [],
    kept: { ...keptOf(seen, new Set(), signature, now), exits: [] },
  };
}

function recentExits(kept: Kept, now: number) {
  return new Map(kept.exits.filter(([, at]) => at > now - DAY));
}

/** A counted check against the kept baseline. */
export function judge(kept: Kept, seen: Seen, now: number): Judged {
  const before = new Set(kept.baseline);
  const inSet = new Set(seen.set);
  const wasUndecided = new Set(kept.undecided);
  const recent = recentExits(kept, now);
  const decided = (id: number) => !seen.undecided.has(id);
  const entered = seen.set.filter((id) => decided(id) && !before.has(id));
  const entries = entered.filter((id) => !wasUndecided.has(id) && !recent.has(id));
  const exits = kept.baseline.filter((id) => decided(id) && !inSet.has(id));
  for (const id of exits) recent.set(id, now);
  const next = {
    ...keptOf(seen, before, kept.signature, now),
    exits: [...recent].slice(-MAX_EXITS),
  };
  return { entries, exits, kept: next };
}
