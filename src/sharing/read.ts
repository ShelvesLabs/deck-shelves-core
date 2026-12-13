// Reading a share: the first code in a text, or a file's JSON, refused whole when it is no share,
// comes from a later version or passes the limits.
import { decodeShare, PACKAGE_LIMIT } from "./code";
import { SHARE_KINDS, type SharePackage } from "./package";

export type ShareRefusal = "not_share" | "newer" | "too_large";
export type ShareRead =
  | { readonly ok: true; readonly share: SharePackage }
  | { readonly ok: false; readonly reason: ShareRefusal };

const MAX_ITEMS = 200;
const MAX_DEPTH = 32;
const MAX_NESTING = 256;

type Doc = Record<string, unknown>;

const isRecord = (value: unknown): value is Doc =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const refused = (reason: ShareRefusal): ShareRead => ({ ok: false, reason });

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

// The package's JSON: a file as it is, or the first code inflated.
async function jsonOf(text: string): Promise<string | ShareRefusal> {
  if (!text.trimStart().startsWith("{")) return (await decodeShare(text)) ?? "not_share";
  return new TextEncoder().encode(text).length > PACKAGE_LIMIT ? "too_large" : text;
}

// Deeper than 32 condition groups, or than any document nests at all.
function tooDeep(value: unknown, groups = 0, levels = 0): boolean {
  if (groups > MAX_DEPTH || levels > MAX_NESTING) return true;
  if (!value || typeof value !== "object") return false;
  const group = Array.isArray((value as Doc).conditions) ? 1 : 0;
  return Object.values(value).some((v) => tooDeep(v, groups + group, levels + 1));
}

const itemCount = (items: Doc) =>
  SHARE_KINDS.reduce((n, kind) => n + (Array.isArray(items[kind]) ? items[kind].length : 0), 0);

const isShare = (raw: unknown): raw is Doc =>
  isRecord(raw) && typeof raw.deckShelvesShare === "number" && isRecord(raw.items);

const isNewer = (raw: Doc, schemaVersion: number) =>
  Number(raw.deckShelvesShare) > 1 || Number(raw.schemaVersion) > schemaVersion;

const tooLarge = (items: Doc) => itemCount(items) > MAX_ITEMS || tooDeep(items);

function checked(raw: unknown, schemaVersion: number): ShareRead {
  if (!isShare(raw)) return refused("not_share");
  if (isNewer(raw, schemaVersion)) return refused("newer");
  return tooLarge(raw.items as Doc) ? refused("too_large") : { ok: true, share: withDefaults(raw) };
}

const recordOr = (value: unknown): Doc => (isRecord(value) ? value : {});

function withDefaults(raw: Doc): SharePackage {
  return {
    deckShelvesShare: 1,
    schemaVersion: Number(raw.schemaVersion) || 0,
    pluginVersion: String(raw.pluginVersion ?? ""),
    items: raw.items as SharePackage["items"],
    collections: recordOr(raw.collections) as SharePackage["collections"],
    providers: recordOr(raw.providers) as SharePackage["providers"],
    leftOut: recordOr(raw.leftOut) as SharePackage["leftOut"],
  };
}

/** The package a code, the two copied lines or a file holds, for a document of `schemaVersion`. */
export async function readShare(text: string, schemaVersion: number): Promise<ShareRead> {
  const json = await jsonOf(text);
  if (json === "not_share" || json === "too_large") return refused(json);
  return checked(parsed(json), schemaVersion);
}
