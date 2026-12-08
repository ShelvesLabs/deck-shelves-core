import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type AccountChoice,
  assignOwner,
  chooseForAccount,
  decideAccount,
  isPerAccount,
  otherAccountCount,
  restoreAccount,
  setPerAccount,
} from "../../src/accounts/buckets";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

interface Inputs {
  decisions: { id: string; document: Doc; key: string; previous?: string }[];
  moves: {
    id: string;
    op: string;
    document: Doc;
    key?: string;
    choice?: AccountChoice;
    perAccount?: boolean;
  }[];
  keys: { id: string; salt: string; accountId: string }[];
}
interface Results {
  decisions: { id: string; decision: string }[];
  moves: { id: string; result: unknown }[];
  keys: { id: string; key: string }[];
}

interface AccountRecord {
  owner?: unknown;
  mode?: unknown;
  buckets?: Record<string, Doc>;
}

const inputs = fixture<Inputs>("inputs/accounts.json");
const results = fixture<Results>("results/accounts.json");
const read = (doc: Doc): SettingsDocument => parseSettings(doc).document;
const ids = (list: unknown) =>
  Array.isArray(list) ? list.map((s) => (typeof s === "string" ? s : s.id)) : list;

// What a move changes that a user sees: whose settings are shown, the shelves, the buckets.
function seen(doc: Doc): Doc {
  const record = (doc.accountSettings ?? {}) as AccountRecord;
  const buckets = Object.fromEntries(
    Object.entries(record.buckets ?? {}).map(([key, bucket]) => [
      key,
      ids((bucket as Doc).shelves),
    ]),
  );
  return {
    owner: record.owner,
    mode: record.mode,
    buckets: record.buckets === undefined ? undefined : buckets,
    perAccount: doc.perAccount ?? isPerAccount(doc),
    shelves: ids(doc.shelves),
    allShelvesOrder: doc.allShelvesOrder,
    activeProfileName: doc.activeProfileName ?? null,
    globalLogoSize: doc.globalLogoSize,
  };
}

function move(m: Inputs["moves"][number]): unknown {
  const doc = read(m.document);
  const key = m.key ?? "";
  if (m.op === "assignOwner") return assignOwner(doc, key);
  if (m.op === "restoreAccount") return restoreAccount(doc, key);
  if (m.op === "chooseForAccount") return chooseForAccount(doc, key, m.choice ?? "keep");
  if (m.op === "setPerAccount") return setPerAccount(doc, m.perAccount ?? true, key);
  return otherAccountCount(doc);
}

describe("the accounts of the 3.4.2 reference", () => {
  it.each(inputs.decisions)("decides $id as the release does", (c) => {
    const expected = results.decisions.find((r) => r.id === c.id)?.decision;
    expect(decideAccount(read(c.document), c.key, c.previous)).toBe(expected);
  });

  it.each(inputs.moves)("moves the settings for $id as the release does", (m) => {
    const expected = results.moves.find((r) => r.id === m.id)?.result;
    const actual = move(m);
    if (typeof expected === "number") expect(actual).toBe(expected);
    else expect(seen(actual as Doc)).toEqual(seen({ ...(expected as Doc) }));
  });

  it.each(inputs.keys)("derives the key $id as the release does", (k) => {
    const key = createHash("sha256")
      .update(k.salt + k.accountId)
      .digest("hex")
      .slice(0, 16);
    expect(key).toBe(results.keys.find((r) => r.id === k.id)?.key);
  });
});
