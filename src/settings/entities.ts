// Saved filters, saved smart filters, profiles and the document's other structured fields.
import { readReverse, readSortKeys } from "./sorting";
import { readHours, readId, readSmartParams, readWeekDays } from "./shelves";
import { readSource } from "./sources";
import { type FieldRule, fieldsOf, TABLE } from "./table";
import type { Trees } from "./trees";
import {
  cut,
  type Doc,
  dropped,
  type Issues,
  isFiniteNumber,
  isRecord,
  type Read,
  readClock,
  readFields,
  readFlag,
  readName,
  readText,
  readTexts,
  readWhole,
} from "./values";
import { readCondition } from "./conditions";
import { readTree } from "./visibility";

const ACCOUNT_KEY = /^[0-9a-f]{16}$/;

const name: Read = (value, at, issues) => readName(value, TABLE.limits.idLength, at, issues);

const onlyTrue: Read = (value, at, issues) => readFlag(value, at, issues) || undefined;

const PROFILE: Readonly<Record<string, Read>> = {
  id: readId,
  updatedAt: readClock,
  name: (value, at, issues) => readText(value, TABLE.limits.idLength, at, issues) || undefined,
  createdAt: (value, at, issues) => readText(value, TABLE.limits.idLength, at, issues),
  snapshot: (value, at, issues) => (isRecord(value) ? value : dropped(value, at, issues)),
  trigger: (value, at, issues) => (isRecord(value) ? value : dropped(value, at, issues)),
  hidden: onlyTrue,
  linkShelves: onlyTrue,
};

function entity(fields: Readonly<Record<string, Read>>, required: readonly string[]) {
  return (value: unknown, at: string, issues: Issues): Doc | undefined => {
    const read = isRecord(value) ? readFields(value, fields, {}, at, issues) : {};
    if (!isRecord(value) || required.some((field) => read[field] === undefined)) {
      issues.push(at);
      return undefined;
    }
    return read;
  };
}

const PREVIEW_KINDS = ["collection", "tab", "wishlist", "store"];

const description: Read = (value, at, issues) =>
  readName(value, TABLE.limits.descriptionLength, at, issues);

// The source a saved filter previews: one of four kinds, never with a child filter of its own.
function previewSource(trees: Trees): Read {
  return (value, at, issues) => {
    const source = readSource(value, at, issues, trees);
    if (!isRecord(source) || source === value || !PREVIEW_KINDS.includes(String(source.type)))
      return dropped(value, at, issues);
    if (source.childFilter === undefined) return source;
    const { childFilter: _, ...kept } = source;
    issues.push(`${at}.childFilter`);
    return kept;
  };
}

// The reader of a saved filter, for documents whose trees have this shape.
export function savedFilterReader(trees: Trees) {
  const tree = trees.keys.savedFilter;
  const fields = {
    id: readId,
    updatedAt: readClock,
    name,
    [tree]: trees.tree,
    description,
    source: previewSource(trees),
  };
  return entity(fields, trees.savedFilterNeedsTree ? ["id", "name", tree] : ["id", "name"]);
}

// The reader of a saved smart filter, for documents whose trees have this shape.
export function savedSmartFilterReader(trees: Trees) {
  const fields: Record<string, Read> = {
    id: readId,
    updatedAt: readClock,
    name,
    mode: (value, at, issues) => readText(value, TABLE.limits.idLength, at, issues) || undefined,
    smartParams: readSmartParams,
    [trees.keys.savedSmartFilter]: trees.tree,
    sort: (value, at, issues) => readSortKeys(value, at, issues),
    sortReverse: readReverse,
    limit: (value, at, issues) => readWhole(value, TABLE.limits.savedFilterLimit, at, issues),
    visibleHours: readHours,
    visibleDaysOfWeek: readWeekDays,
    visibility: readTree,
  };
  return entity(fields, ["id", "name", "mode"]);
}

export const readProfile = entity(PROFILE, ["id", "name", "snapshot"]);

const TARGET_KINDS = ["shelf", "smartShelf", "savedFilter", "savedSmartFilter"];

// What an alert follows: a shelf, a smart shelf, a saved filter or a saved smart filter, by id.
const readTarget: Read = (value, at, issues) => {
  if (!isRecord(value) || !TARGET_KINDS.includes(String(value.kind)))
    return dropped(value, at, issues);
  const id = readId(value.id, `${at}.id`, issues);
  return id === undefined ? dropped(value, at, issues) : { kind: value.kind, id };
};

const ALERT: Readonly<Record<string, Read>> = {
  id: readId,
  updatedAt: readClock,
  name,
  enabled: readFlag,
  target: readTarget,
  condition: readCondition,
  leaving: readFlag,
};

/** An alert; one without an id or a target it can follow is dropped. */
export function readAlert(value: unknown, at: string, issues: Issues): Doc | undefined {
  const read = isRecord(value) ? readFields(value, ALERT, TABLE.alert, at, issues) : {};
  if (read.id === undefined || read.target === undefined) {
    issues.push(at);
    return undefined;
  }
  return read;
}

// The per-account record, by shape: never an account's id, only its key and fields.
export function readAccountRecord(value: unknown, at: string, issues: Issues): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const record: Doc = {};
  if (value.mode === "shared") record.mode = "shared";
  if (typeof value.owner === "string" && ACCOUNT_KEY.test(value.owner)) record.owner = value.owner;
  if (isRecord(value.buckets)) record.buckets = readBuckets(value.buckets);
  return record;
}

function readBuckets(buckets: Doc): Doc {
  const kept: Doc = {};
  const accountFields = fieldsOf("account");
  for (const [key, bucket] of Object.entries(buckets)) {
    if (Object.keys(kept).length >= (TABLE.fields.accountSettings?.maxItems ?? 0)) break;
    if ((key !== "legacy" && !ACCOUNT_KEY.test(key)) || !isRecord(bucket)) continue;
    kept[key] = Object.fromEntries(
      accountFields.filter((f) => f in bucket).map((f) => [f, bucket[f]]),
    );
  }
  return kept;
}

// The last starter pack applied, kept so that undoing it removes exactly what it added.
export function readStarterApply(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): Doc | undefined {
  if (!isRecord(value) || typeof value.packId !== "string") return dropped(value, at, issues);
  const ids = (list: unknown) =>
    Array.isArray(list) ? (readTexts(list, rule, at, issues) ?? []) : [];
  const previous = isRecord(value.prevSettings) ? value.prevSettings : {};
  return {
    packId: cut(value.packId, rule?.maxLength),
    at: isFiniteNumber(value.at) ? value.at : 0,
    addedShelfIds: ids(value.addedShelfIds),
    addedSmartIds: ids(value.addedSmartIds),
    prevSettings: Object.fromEntries(
      Object.entries(previous).map(([key, v]) => [cut(key, rule?.maxLength), v]),
    ),
  };
}

function readCombo(combo: string, upper: boolean, maxLength: number | undefined): string | null {
  const text = cut(upper ? combo.trim().toUpperCase() : combo.trim(), maxLength).trim();
  return text === "" ? null : text;
}

// Bindings by action; null keeps an action unbound, and pad buttons read in upper case.
export function readBindings(upper: boolean) {
  return (value: unknown, rule: FieldRule | undefined, at: string, issues: Issues) => {
    if (!isRecord(value)) return dropped(value, at, issues);
    const out: Doc = {};
    for (const action of rule?.values ?? []) {
      const combo = value[action];
      if (combo === null) out[action] = null;
      else if (typeof combo === "string") out[action] = readCombo(combo, upper, rule?.maxLength);
      else dropped(combo, `${at}.${action}`, issues);
    }
    return out;
  };
}

export function readActions(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): string[] | undefined {
  if (!Array.isArray(value)) return dropped(value, at, issues);
  const actions = [...new Set(value.filter((action) => rule?.values?.includes(action)))];
  if (actions.length !== value.length) issues.push(at);
  return actions;
}

// A map of names to flags, as the integrations and feature toggles keep them.
export function readFlagMap(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const out: Doc = {};
  for (const [key, raw] of Object.entries(value)) {
    const flag = readFlag(raw, `${at}.${key}`, issues);
    if (flag !== undefined && key !== "__proto__") out[cut(key, rule?.maxLength)] = flag;
  }
  return out;
}

// Deleted entity ids and the time each was deleted.
export function readTombstones(
  value: unknown,
  rule: FieldRule | undefined,
  at: string,
  issues: Issues,
): Doc | undefined {
  if (!isRecord(value)) return dropped(value, at, issues);
  const out: Doc = {};
  for (const [id, time] of Object.entries(value)) {
    const clock = readClock(time, `${at}.${id}`, issues);
    if (clock !== undefined && id !== "" && id !== "__proto__")
      out[cut(id, rule?.maxLength)] = clock;
  }
  return out;
}
