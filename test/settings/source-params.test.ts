// The values set for a plugin's source: what a read keeps of them on both sides, and every way a
// shelf leaves the document and comes back with them.
import { describe, expect, it } from "vitest";
import { applyBundle, buildBundle } from "../../src/backups/files";
import { appliedDocument, takeSnapshot } from "../../src/profiles/profiles";
import {
  mergeCategories,
  type Profile,
  parseSettings,
  pickCategories,
  type SettingsDocument,
} from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { encodeShare } from "../../src/sharing/code";
import { shareDraft, sharePackage } from "../../src/sharing/package";
import { readShare } from "../../src/sharing/read";
import { collectionsOf, refsOf, withCollection } from "../../src/sharing/refs";
import { shelfCommands } from "../../src/shelves/commands";
import { mergeSettings } from "../../src/sync/merge";
import { sanitizeInBackend } from "../support/backend";
import { recordedInput } from "../support/recorded";

const NOW = Date.parse("2026-10-15T15:00:00Z");
const parse = (raw: unknown) => parseSettings(raw).document as SettingsDocument;
const input = () => recordedInput<{ document: Doc }>("source-params").document;
const document = () => parse(input());

const external = (params?: unknown, more: Doc = {}) => ({
  type: "external",
  sourceId: "acme.picks",
  ...(params === undefined ? {} : { params }),
  ...more,
});
const shelfOn = (source: Doc, id = "s") => ({ id, title: id, source });
const sourcesOf = (doc: unknown) => ((doc as Doc).shelves as Doc[]).map((s) => s.source);
const STORED = sourcesOf(input());

// One source read in the renderer and, from what the backend keeps of it, read again.
function read(source: Doc) {
  const raw = { shelves: [shelfOn(source)] };
  const { document: doc, issues } = parseSettings(raw);
  expect(parse(sanitizeInBackend([raw])[0])).toEqual(doc);
  expect(sourcesOf(parse(doc))).toEqual(sourcesOf(doc));
  return { source: sourcesOf(doc)[0] as Doc, issues };
}
const paramsOf = (params: unknown) => read(external(params)).source.params;

const flags = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, true]));

describe("the values of a plugin's source", () => {
  it("are kept as stored, a flag, a number, a text or a list of texts", () => {
    const { issues } = parseSettings(input());
    expect(sourcesOf(document())).toEqual(STORED);
    expect(issues.filter((at) => at.includes("params"))).toEqual([]);
    expect(sourcesOf(parse(sanitizeInBackend([input()])[0]))).toEqual(STORED);
  });

  it("are left out whole past a bound, and counted by character on both sides", () => {
    const wide = "🎮";
    const kept = {
      [wide.repeat(40)]: 1,
      text: wide.repeat(256),
      texts: [wide.repeat(64), ...Array<string>(31).fill("a")],
    };
    const past = {
      [wide.repeat(41)]: 1,
      long: wide.repeat(257),
      wide: [wide.repeat(65)],
      many: Array<string>(33).fill("a"),
      mixed: ["a", 1],
      record: { a: 1 },
      nothing: null,
    };
    expect(paramsOf({ ...past, ...kept })).toEqual(kept);
    expect(read(external({ ...kept, ...past })).issues).toContain("shelves.0.source.params");
  });

  it("are at most 16, the same ones on both sides", () => {
    const names = Array.from({ length: 20 }, (_, i) => `p${i}`);
    expect(paramsOf(flags(names))).toEqual(flags(names.slice(0, 16)));
    const digits = [...names, "7", "007", "4294967295", "4294967294"];
    expect(paramsOf(flags(digits))).toEqual(flags(["7", "4294967294", ...names.slice(0, 14)]));
  });

  it("take no name that would set an object's prototype", () => {
    const raw = JSON.parse('{"__proto__":["a"],"constructor":"b"}');
    expect(paramsOf(raw)).toEqual({ constructor: "b" });
  });

  it("belong to a plugin's source alone, and are written on none without them", () => {
    const collection = { type: "collection", collectionId: "c1" };
    expect(read({ ...collection, params: { a: 1 } }).source).toEqual(collection);
    const list = { type: "builtin", sourceId: "pinned_games" };
    expect(read({ ...list, params: { a: 1 } }).source).toEqual(list);
    for (const none of [undefined, null, {}, [], "x", { a: null }])
      expect(read(external(none)).source).toEqual(external());
  });
});

describe("a shelf's values", () => {
  it("go out and back with an export, a category, a profile and a share", async () => {
    const again = (doc: unknown) => JSON.parse(JSON.stringify(doc));
    const bundle = again(buildBundle(document()));
    expect(sourcesOf(applyBundle(parse({}), bundle))).toEqual(STORED);
    const picked = again(pickCategories(document(), ["shelves"]));
    expect(sourcesOf(mergeCategories(parse({}), picked, ["shelves"]))).toEqual(STORED);
    const snapshot = takeSnapshot(document());
    const profile = { id: "p", name: "P", linkShelves: true, snapshot } as unknown as Profile;
    expect(sourcesOf(appliedDocument(parse({}), profile))).toEqual(STORED);
    const { shelves } = document();
    const names = { collection: () => undefined, provider: () => undefined };
    const share = sharePackage(
      { deckShelvesSnapshot: 1, state: { shelves }, options: { gameLists: false } },
      { schemaVersion: 3, pluginVersion: "3.5.0", names },
    );
    const received = await readShare(await encodeShare(JSON.stringify(share)), 3);
    expect(received.ok && sourcesOf(received.share.items)).toEqual(STORED);
  });

  it("go with the newer copy of a merge", () => {
    const local = document() as Doc;
    const older = ((local.shelves as Doc[]) ?? []).map((s) => ({
      ...s,
      source: external({ most: 1 }),
      updatedAt: 1,
    }));
    const remote = { ...local, shelves: older } as Doc;
    expect(sourcesOf(mergeSettings(local, remote, { now: NOW }))).toEqual(STORED);
    expect(sourcesOf(mergeSettings(remote, local, { now: NOW }))).toEqual(STORED);
  });

  it("go with a duplicate and with a shelf folded into another", async () => {
    let doc = document();
    const save = async (next: SettingsDocument) => {
      doc = next;
      return true;
    };
    const store = { current: () => doc, save };
    const commands = shelfCommands({ store, environment: { random: () => 0.5 } });
    const copy = await commands.duplicate("picks", "(copy)");
    expect(copy?.source).toEqual(STORED[0]);
    await commands.compose(String(copy?.id), "picks");
    expect(sourcesOf(parse(doc))[0]).toMatchObject({ sources: [STORED[0], STORED[0]] });
  });
});

describe("a value named like a field of the document", () => {
  const params = {
    type: "collection",
    collectionId: "c1",
    filter: "appIdList",
    field: "acme.length",
    mode: "acme.recipe",
    kind: "bluetoothConnected",
    mac: "x",
    image: "cover",
    manualOrder: ["1", "2"],
    hiddenAppIds: ["3"],
  };
  const item = shelfOn(external(params));

  it("names no collection or plugin, and is never switched with one", () => {
    expect(collectionsOf(item)).toEqual([]);
    expect(refsOf("shelves", item)).toEqual([{ kind: "source", id: "acme.picks" }]);
    const beside = { type: "collection", collectionId: "c1" };
    const both = { sources: [beside, external(params)] };
    expect(withCollection(both, "c1", "c2")).toEqual({
      sources: [{ ...beside, collectionId: "c2" }, external(params)],
    });
  });

  it("stays in a share that leaves the game lists out", () => {
    const [shared] = shareDraft({ shelves: [item] }, false);
    expect(shared).toMatchObject({ leftOut: [], games: 0 });
    const names = { collection: () => undefined, provider: () => undefined };
    const share = sharePackage(
      { deckShelvesSnapshot: 1, state: { shelves: [item] }, options: { gameLists: false } },
      { schemaVersion: 3, pluginVersion: "3.5.0", names },
    );
    expect(share.items.shelves?.[0]?.source).toEqual(external(params));
  });
});
