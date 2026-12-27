// Shelves and smart shelves as the document stores them.
import { readReverse, readSortKeys } from "./sorting";
import { readSource } from "./sources";
import { type FieldRule, type Rules, TABLE } from "./table";
import type { Trees } from "./trees";
import {
  cut,
  type Doc,
  dropped,
  type Issues,
  isFiniteNumber,
  isRecord,
  keepUnknown,
  type Read,
  readAppIds,
  readClock,
  readFields,
  readFlag,
  readName,
  readOneOf,
  readText,
  readWhole,
} from "./values";
import { readTree } from "./visibility";

/** Whether a stored shelf or smart shelf shows every game of its result, whatever its limit. */
export const isUnlimited = (shelf: Doc) => shelf.unlimited === true;

const LOOK_FLAGS = [
  "matchNativeSize",
  "highlightFirst",
  "highlightAll",
  "highlightRandom",
  "enableLogo",
  "enableIcon",
  "enableDescription",
  "descriptionBelowLogo",
  "logoBelowShelf",
  "fullPageShelf",
  "hideStatusLine",
  "hideNewBadge",
  "hideDiscountBadge",
  "hideCompatIcons",
  "hideNonSteamBadge",
  "hideShelfTitle",
  "hideGameNames",
  "hideInstallIndicator",
  "hideSeeMore",
  "hideRefreshCard",
  "heroEnabled",
  "gameInfoAbove",
  "friendsPlayingOverlay",
  "friendsPlayingOverlayRecent",
  "dedupeByExactName",
  "autoCollapseWhenEmpty",
];

const whole =
  (rule: FieldRule | undefined): Read =>
  (value, at, issues) =>
    readWhole(value, rule, at, issues);

export const readId: Read = (value, at, issues) => {
  const id = readText(value, TABLE.limits.idLength, at, issues);
  return id === "" ? undefined : id;
};

// A recipe's id: 1 to 64 characters, never cut, since a cut id names another recipe.
const readMode: Read = (value, at, issues) =>
  typeof value === "string" && value !== "" && cut(value, TABLE.limits.idLength) === value
    ? value
    : dropped(value, at, issues);

function lookFields(): Record<string, Read> {
  const fields: Record<string, Read> = {};
  for (const name of LOOK_FLAGS) fields[name] = readFlag;
  for (const [name, rule] of Object.entries(TABLE.look)) {
    fields[name] = rule.values
      ? (value, at, issues) => readOneOf(value, rule.values, at, issues)
      : whole(rule);
  }
  return fields;
}

function commonFields(rules: Rules): Record<string, Read> {
  return {
    id: readId,
    updatedAt: readClock,
    // A title of only spaces takes the default, as one that is not text does.
    title: (value, at, issues) => readName(value, rules.title?.maxLength, at, issues),
    enabled: readFlag,
    hidden: readFlag,
    limit: whole(rules.limit),
    unlimited: readFlag,
    randomHoldHours: whole(rules.randomHoldHours),
    sort: (value, at, issues) => readSortKeys(value, at, issues),
    sortReverse: readReverse,
    manualOrder: readAppIds,
    manualBaseSort: (value, at, issues) => readSortKeys(value, at, issues, ["manual"]),
    manualBaseSortReverse: readReverse,
    ...lookFields(),
    highlightedAppIds: readAppIds,
    hiddenAppIds: readAppIds,
    visibility: readTree,
    autoPin: readTree,
    autoCollapse: readTree,
  };
}

function readContent(value: unknown, rule: FieldRule | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? cut(value, rule?.maxLength) : undefined;
}

// An address the editor gives without a scheme gets https://; one that still is not an address
// is dropped with its link.
const ADDRESS = /^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i;

function readAddress(value: string, maxLength: number | undefined): string | undefined {
  const raw = value.trim();
  if (raw === "") return undefined;
  const address = cut(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, maxLength);
  return ADDRESS.test(address) ? address : undefined;
}

function readLink(value: unknown, hasContent: boolean): Doc | undefined {
  if (!hasContent || !isRecord(value) || typeof value.value !== "string" || value.value === "") {
    return undefined;
  }
  const maxLength = TABLE.card.linkValue?.maxLength;
  if (value.type === "app") return { type: "app", value: cut(value.value, maxLength) };
  const address = value.type === "url" ? readAddress(value.value, maxLength) : undefined;
  return address === undefined ? undefined : { type: "url", value: address };
}

const oneOf =
  (rule: FieldRule | undefined): Read =>
  (value, at, issues) =>
    readOneOf(value, rule?.values, at, issues);

const CARD_FIELDS: Readonly<Record<string, Read>> = {
  position: whole(TABLE.card.position),
  heroImage: (value) => readContent(value, TABLE.card.heroImage),
  size: oneOf(TABLE.card.size),
  alpha: (value, at, issues) =>
    isFiniteNumber(value) && value >= 0 && value <= 1 ? value : dropped(value, at, issues),
  placeholder: readFlag,
  shadowMode: oneOf(TABLE.card.shadowMode),
};

// A decoration card: an image or, without one, a text; a link only when it has either.
function readCard(value: unknown, at: string, issues: Issues): Doc[] {
  if (!isRecord(value) || (value.position != null && !isFiniteNumber(value.position))) {
    issues.push(at);
    return [];
  }
  const card = readFields(value, CARD_FIELDS, TABLE.card, at, issues);
  const image = readContent(value.image, TABLE.card.image);
  const text = image === undefined ? readContent(value.text, TABLE.card.text) : undefined;
  if (image !== undefined) card.image = image;
  if (text !== undefined) card.text = text;
  const link = readLink(value.link, image !== undefined || text !== undefined);
  if (link) card.link = link;
  return [card];
}

const readCards: Read = (value, at, issues) =>
  Array.isArray(value)
    ? value.flatMap((card, i) => readCard(card, `${at}.${i}`, issues))
    : dropped(value, at, issues);

const hour = (value: unknown): number | undefined => {
  const n = isFiniteNumber(value) ? Math.trunc(value) + 0 : -1;
  return n >= 0 && n <= 23 ? n : undefined;
};

function readDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isFiniteNumber)
    .map((day) => Math.trunc(day) + 0)
    .filter((day) => day >= 0 && day <= 6);
}

function readRange(value: unknown): Doc[] {
  if (!isRecord(value)) return [];
  const start = hour(value.start);
  const end = hour(value.end);
  if (start === undefined || end === undefined) return [];
  const days = readDays(value.days);
  return [days.length > 0 ? { start, end, days } : { start, end }];
}

// Hour ranges; a single range as one object, as early releases wrote it, reads as a list.
export const readHours: Read = (value, at, issues) => {
  const ranges = isRecord(value) ? [value] : value;
  if (!Array.isArray(ranges)) return dropped(value, at, issues);
  const read = ranges.flatMap(readRange);
  if (read.length !== ranges.length) issues.push(at);
  return read;
};

// Days of the week, each once and in order.
export const readWeekDays: Read = (value, at, issues) => {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const days = [...new Set(readDays(value))].sort((a, b) => a - b);
  if (days.length !== value.length) issues.push(at);
  return days;
};

export const readSmartParams: Read = (value, at, issues) => {
  if (!isRecord(value)) return dropped(value, at, issues);
  const params = Object.fromEntries(
    Object.entries(value).filter(([key, n]) => key !== "" && isFiniteNumber(n)),
  );
  if (Object.keys(params).length !== Object.keys(value).length) issues.push(at);
  return params;
};

function readModes(value: unknown, at: string, issues: Issues): string[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const rule = TABLE.smartShelf.compositeModes;
  return value
    .filter((mode): mode is string => typeof mode === "string" && mode !== "")
    .map((mode) => cut(mode, rule?.maxLength))
    .slice(0, rule?.maxItems);
}

// A year as a whole number in the table's range; any other value is dropped, never moved.
const readYear: Read = (value, at, issues) => {
  const rule = TABLE.shelf.year;
  const fits = Number.isInteger(value) && (value as number) >= (rule?.min ?? -Infinity);
  return fits && (value as number) <= (rule?.max ?? Infinity) ? value : dropped(value, at, issues);
};

function shelfFields(trees: Trees): Record<string, Read> {
  return {
    ...commonFields(TABLE.shelf),
    source: (value, at, issues) => readSource(value, at, issues, trees),
    syntheticCards: readCards,
    discountBadgeMode: oneOf(TABLE.shelf.discountBadgeMode),
    discountBadgeFocusMode: oneOf(TABLE.shelf.discountBadgeFocusMode),
    kind: oneOf(TABLE.shelf.kind),
    year: readYear,
  };
}

function smartFields(trees: Trees): Record<string, Read> {
  return {
    ...commonFields(TABLE.smartShelf),
    mode: readMode,
    [trees.keys.smartShelf]: trees.tree,
    refreshIntervalMinutes: whole(TABLE.smartShelf.refreshIntervalMinutes),
    smartParams: readSmartParams,
    compositeModes: readModes,
    compositeCombine: (value, at, issues) =>
      readOneOf(value, ["union", "intersection"], at, issues),
    visibleHours: readHours,
    visibleDaysOfWeek: readWeekDays,
  };
}

// The reader of a shelf, for documents whose trees have this shape; unset without an id.
export function shelfReader(trees: Trees) {
  const fields = shelfFields(trees);
  return (value: unknown, at: string, issues: Issues): Doc | undefined => {
    const shelf = isRecord(value) ? readFields(value, fields, TABLE.shelf, at, issues) : {};
    if (!isRecord(value) || shelf.id === undefined) {
      issues.push(at);
      return undefined;
    }
    keepUnknown(value, shelf, fields);
    return shelf;
  };
}

// The reader of a smart shelf, whatever recipe its mode names; unset without an id or a mode.
export function smartShelfReader(trees: Trees) {
  const fields = smartFields(trees);
  return (value: unknown, at: string, issues: Issues): Doc | undefined => {
    const smart = isRecord(value) ? readFields(value, fields, TABLE.smartShelf, at, issues) : {};
    if (!isRecord(value) || smart.id === undefined || smart.mode === undefined) {
      issues.push(at);
      return undefined;
    }
    keepUnknown(value, smart, fields);
    return smart;
  };
}
