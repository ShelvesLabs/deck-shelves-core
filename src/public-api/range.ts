// Contract versions and ranges: `>=`, `>`, `<=`, `<` or `=` with a full version, comparators joined
// by white space and sets by `||`. Anything else is malformed and never satisfies.

interface Version {
  readonly core: readonly [number, number, number];
  readonly tail: readonly string[];
}

const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/i;
const COMPARATOR = /^(>=|<=|>|<|=)?\s*(\S+)$/;

export function parseVersion(text: string): Version | undefined {
  const m = VERSION.exec(text.trim());
  if (!m) return undefined;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], tail: m[4] ? m[4].split(".") : [] };
}

function compareIds(a: string, b: string): number {
  const [na, nb] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (na && nb) return Number(a) - Number(b);
  if (na !== nb) return na ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a.core[i] as number) - (b.core[i] as number);
    if (d !== 0) return d;
  }
  if (!a.tail.length || !b.tail.length) return b.tail.length - a.tail.length;
  for (let i = 0; i < Math.min(a.tail.length, b.tail.length); i++) {
    const d = compareIds(a.tail[i] as string, b.tail[i] as string);
    if (d !== 0) return d;
  }
  return a.tail.length - b.tail.length;
}

const sameCore = (a: Version, b: Version) => a.core.every((n, i) => n === b.core[i]);

type Set_ = { op: string; version: Version }[];

// The sets of a range, or undefined when the range is malformed.
function parseRange(range: string): Set_[] | undefined {
  if (typeof range !== "string" || range.trim() === "") return undefined;
  const sets: Set_[] = [];
  for (const part of range.split("||")) {
    const tokens = part
      .trim()
      .replace(/(>=|<=|>|<|=)\s+/g, "$1")
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return undefined;
    const set: Set_ = [];
    for (const token of tokens) {
      const m = COMPARATOR.exec(token);
      const version = m ? parseVersion(m[2] as string) : undefined;
      if (!m || !version) return undefined;
      set.push({ op: m[1] ?? "=", version });
    }
    sets.push(set);
  }
  return sets;
}

export const isRange = (range: string): boolean => parseRange(range) !== undefined;

const HOLDS: Readonly<Record<string, (d: number) => boolean>> = {
  ">=": (d) => d >= 0,
  ">": (d) => d > 0,
  "<=": (d) => d <= 0,
  "<": (d) => d < 0,
  "=": (d) => d === 0,
};

/** Whether `version` satisfies `range`; a pre-release only through a set naming its own core. */
export function satisfies(range: string, version: string): boolean {
  const sets = parseRange(range);
  const v = parseVersion(version);
  if (!sets || !v) return false;
  return sets.some(
    (set) =>
      set.every((c) => HOLDS[c.op]?.(compare(v, c.version)) === true) &&
      (v.tail.length === 0 || set.some((c) => c.version.tail.length > 0 && sameCore(c.version, v))),
  );
}

/** The contract version of a package release: its own with the patch at 0, a pre-release as is. */
export function contractVersionOf(packageVersion: string): string {
  return packageVersion.replace(/^(\d+\.\d+)\.\d+$/, "$1.0");
}
