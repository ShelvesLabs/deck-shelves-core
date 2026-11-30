// The per-account record of the document: whose account fields the top level holds, and the other
// accounts' fields under their keys. The top level always holds one account's plain settings, so an
// earlier build reads it as a plain document.
import { defaultSettings, fieldsOf, type SettingsDocument } from "../settings/model";

export const LEGACY_BUCKET = "legacy";

export interface AccountRecord {
  readonly mode?: "shared";
  readonly owner?: string;
  readonly buckets?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export type AccountDecision = "none" | "assign" | "restore" | AccountQuestion;
/** `ask-legacy`: the device's settings from before any owner; `ask-new`: another owner's. */
export type AccountQuestion = "ask-legacy" | "ask-new";
export type AccountChoice = "keep" | "fresh";

// What tells settings someone made from settings nobody touched.
const CONTENT_FIELDS = ["shelves", "smartShelves", "savedFilters", "savedSmartFilters", "profiles"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function accountRecordOf(doc: SettingsDocument | undefined): AccountRecord {
  const raw = doc?.accountSettings;
  return isRecord(raw) ? (raw as AccountRecord) : {};
}

export const isPerAccount = (doc: SettingsDocument | undefined): boolean =>
  accountRecordOf(doc).mode !== "shared";

export function otherAccountCount(doc: SettingsDocument | undefined): number {
  const record = accountRecordOf(doc);
  return Object.keys(record.buckets ?? {}).filter((key) => key !== record.owner).length;
}

function holdsContent(doc: SettingsDocument): boolean {
  return CONTENT_FIELDS.some((field) => {
    const value = doc[field];
    return Array.isArray(value) && value.length > 0;
  });
}

export function decideAccount(
  doc: SettingsDocument | undefined,
  key: string,
  previous: string | undefined,
): AccountDecision {
  if (!doc || !isPerAccount(doc)) return "none";
  const record = accountRecordOf(doc);
  if (record.owner === key) return "none";
  // Settings without an owner may be someone else's; they are taken only when this account used
  // the device last or when nobody made anything yet.
  if (!record.owner) return previous === key || !holdsContent(doc) ? "assign" : "ask-legacy";
  return record.buckets?.[key] ? "restore" : "ask-new";
}

function accountFieldsOf(doc: SettingsDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fieldsOf("account")) if (doc[field] !== undefined) out[field] = doc[field];
  return out;
}

function withAccountFields(
  doc: SettingsDocument,
  fields: Readonly<Record<string, unknown>> | undefined,
): SettingsDocument {
  const blank = defaultSettings();
  const next: Record<string, unknown> = { ...doc };
  for (const field of fieldsOf("account")) {
    const value = fields && field in fields ? fields[field] : blank[field];
    if (value === undefined) delete next[field];
    else next[field] = value;
  }
  return next;
}

const withRecord = (doc: SettingsDocument, record: AccountRecord): SettingsDocument => ({
  ...doc,
  accountSettings: record,
});

export const assignOwner = (doc: SettingsDocument, key: string): SettingsDocument =>
  withRecord(doc, { ...accountRecordOf(doc), owner: key });

export function restoreAccount(doc: SettingsDocument, key: string): SettingsDocument {
  const record = accountRecordOf(doc);
  const buckets = { ...record.buckets };
  if (record.owner) buckets[record.owner] = accountFieldsOf(doc);
  const mine = buckets[key];
  delete buckets[key];
  return withRecord(withAccountFields(doc, mine), { ...record, owner: key, buckets });
}

export function chooseForAccount(
  doc: SettingsDocument,
  key: string,
  choice: AccountChoice,
): SettingsDocument {
  const record = accountRecordOf(doc);
  const buckets = { ...record.buckets };
  if (choice === "fresh" || record.owner)
    buckets[record.owner ?? LEGACY_BUCKET] = accountFieldsOf(doc);
  const next = choice === "fresh" ? withAccountFields(doc, undefined) : doc;
  return withRecord(next, { ...record, owner: key, buckets });
}

export function setPerAccount(
  doc: SettingsDocument,
  perAccount: boolean,
  currentKey: string | undefined,
): SettingsDocument {
  const { mode: _mode, ...record } = accountRecordOf(doc);
  if (!perAccount) return withRecord(doc, { ...record, mode: "shared" });
  return withRecord(doc, currentKey ? { ...record, owner: currentKey } : record);
}
