// The filter trees of documents below version 3, in the shape the earlier line stored them: groups
// of items with an inverted flag and parameters, and the flat filter of early releases. Read only to
// be converted to conditions.
import { readReverse, readSortKeys } from "./sorting";
import {
  type Doc,
  dropped,
  type Issues,
  isRecord,
  type Read,
  readFlag,
  readOneOf,
  readOpen,
  readText,
  readWhole,
} from "./values";

const GROUP_MODES = ["and", "or"];
const DECK_LEVELS = ["verified", "playable", "unsupported", "unknown"];

function readItem(value: unknown, at: string, issues: Issues): Doc[] {
  if (!isRecord(value) || typeof value.type !== "string" || value.type === "") {
    issues.push(at);
    return [];
  }
  const item: Doc = { type: value.type };
  const inverted = readFlag(value.inverted, `${at}.inverted`, issues);
  if (inverted !== undefined) item.inverted = inverted;
  if (isRecord(value.params)) item.params = value.params;
  else dropped(value.params, `${at}.params`, issues);
  return [item];
}

// A group; items that are not a list stay as they are, for the migrations to skip.
export function readEarlierGroup(value: unknown, at: string, issues: Issues): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const mode = readOneOf(value.mode, GROUP_MODES, `${at}.mode`, issues) ?? "and";
  if (value.items == null) return { mode, items: [] };
  if (!Array.isArray(value.items)) {
    issues.push(`${at}.items`);
    return { mode, items: value.items };
  }
  const items = value.items.flatMap((item, i) => readItem(item, `${at}.items.${i}`, issues));
  return { mode, items };
}

function readLevels(value: unknown, at: string, issues: Issues): string[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const levels = value.filter((level) => DECK_LEVELS.includes(level));
  if (levels.length !== value.length) issues.push(at);
  return levels;
}

const FLAT_FIELDS: Readonly<Record<string, Read>> = {
  favorites: readFlag,
  nonSteam: readFlag,
  installed: readFlag,
  updatePending: readFlag,
  hidden: (value, at, issues) => (value === "only" ? value : readFlag(value, at, issues)),
  playedWithinDays: (value, at, issues) => readWhole(value, { min: 1 }, at, issues),
  minPlaytimeMinutes: (value, at, issues) => readWhole(value, { min: 0 }, at, issues),
  maxPlaytimeMinutes: (value, at, issues) => readWhole(value, { min: 0 }, at, issues),
  nameIncludes: (value, at, issues) => readText(value, undefined, at, issues),
  nameRegex: (value, at, issues) => readText(value, undefined, at, issues),
  deckCompatibility: readLevels,
  sort: (value, at, issues) => readSortKeys(value, at, issues),
  sortReverse: readReverse,
  filterGroup: readEarlierGroup,
};

// The flat filter of a filter source: its known fields read, any other field kept.
export function readEarlierFlatFilter(value: unknown, at: string, issues: Issues): Doc {
  return readOpen(value, FLAT_FIELDS, at, issues);
}
