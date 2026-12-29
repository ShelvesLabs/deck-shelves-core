// A game language condition is carried as stored by the model, a settings file, a share code and
// a restored snapshot: Steam's own language stays "current", never one language's tag.
import { describe, expect, it } from "vitest";
import { backups } from "../../src/backups/backups";
import { applyBundle, buildBundle } from "../../src/backups/files";
import {
  defaultSettings,
  migrate,
  parseSettings,
  SCHEMA_VERSION,
  type SettingsDocument,
} from "../../src/settings/model";
import { encodeShare } from "../../src/sharing/code";
import { fitShare } from "../../src/sharing/fit";
import { sharePackage } from "../../src/sharing/package";
import { readShare } from "../../src/sharing/read";
import { manualEnvironment, scriptedBackend } from "../support/fakes";
import type { Doc } from "../../src/settings/values";

const language = (options: Doc, more: Doc = {}) => ({ filter: "gameLanguage", options, ...more });

const SAME_AS_STEAM = language({ language: "current", subtitles: true, audio: true, match: "any" });
const NOT_DUBBED = language({ language: "pt-BR", audio: true }, { negate: true });
// A language no list names and an option this version does not read.
const UNREAD = language({ language: "xx", interface: true, signed: true, match: "all" });
const CONDITIONS = [SAME_AS_STEAM, NOT_DUBBED, UNREAD];

const shelf = (id: string, source: Doc) => ({ id, title: id, enabled: true, limit: 20, source });
const SHELVES = [
  shelf("a", { type: "filter", filter: { condition: { match: "all", conditions: CONDITIONS } } }),
  shelf("b", { type: "tab", tab: "all", childFilter: SAME_AS_STEAM }),
  shelf("c", {
    type: "composite",
    combine: "union",
    sources: [{ type: "tab", tab: "all" }],
    postFilter: NOT_DUBBED,
  }),
];
const DOCUMENT = { ...migrate(defaultSettings()), shelves: SHELVES } as unknown as SettingsDocument;

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const sourcesOf = (shelves: unknown) => (shelves as Doc[]).map((s) => s.source);
const SOURCES = sourcesOf(SHELVES);

describe("a game language condition, as stored", () => {
  it("is read by the model with every option it holds", () => {
    const read = parseSettings(copy(DOCUMENT)).document;
    expect(sourcesOf(read.shelves)).toEqual(SOURCES);
  });

  it("goes out in a settings file and comes back the same", () => {
    const file = copy(buildBundle(DOCUMENT, ["shelves"]));
    const empty = migrate(defaultSettings()) as unknown as SettingsDocument;
    expect(sourcesOf(applyBundle(empty, file, "replace").shelves)).toEqual(SOURCES);
    expect(sourcesOf(applyBundle(empty, file).shelves)).toEqual(SOURCES);
  });

  it("goes through a share code with nothing left out and no line on the import", async () => {
    const sent = sharePackage(
      { deckShelvesSnapshot: 1, state: { shelves: SHELVES }, options: { gameLists: true } },
      {
        schemaVersion: SCHEMA_VERSION,
        pluginVersion: "3.6.0",
        names: { collection: () => undefined, provider: () => undefined },
      },
    );
    expect(sent.leftOut).toEqual({});
    const read = await readShare(await encodeShare(JSON.stringify(sent)), SCHEMA_VERSION);
    if (!read.ok) throw new Error(read.reason);
    const fitted = fitShare(read.share, {
      holds: () => true,
      online: false,
      random: () => 0.5,
      words: (key) => key,
    });
    const { state, report } = fitted as { state: Doc; report: { file: string[]; items: Doc } };
    expect(sourcesOf(state.shelves)).toEqual(SOURCES);
    expect([report.file, Object.values(report.items).flat()]).toEqual([[], []]);
  });

  it("comes back from a snapshot the same", async () => {
    const backend = scriptedBackend({
      restore_backup: () => ({ ok: true, state: copy(DOCUMENT) }),
    });
    const kept = backups({ backend, environment: manualEnvironment(), show: () => {} });
    const restored = await kept.restore("settings-20261101-100000-manual.json");
    expect(sourcesOf(restored?.shelves)).toEqual(SOURCES);
  });
});
