// Each reference document, and one with both kinds of shelves, read and written again: what the
// store saves after a command to each kind, what the backend keeps of it and what an export
// holds; the merge with another device's copy; and a profile's snapshot.
import { describe, expect, it } from "vitest";
import { buildBundle } from "../../src/backups/files";
import { appliedDocument, takeSnapshot } from "../../src/profiles/profiles";
import { type Profile, parseSettings, type SettingsDocument } from "../../src/settings/model";
import { createSettingsStore } from "../../src/settings/store";
import type { Doc } from "../../src/settings/values";
import { shelfCommands } from "../../src/shelves/commands";
import { mergeSettings } from "../../src/sync/merge";
import { sanitizeInBackend } from "../support/backend";
import { manualEnvironment, scriptedBackend } from "../support/fakes";
import { recordedFile, recordedInput, recordedText } from "../support/recorded";
import { fixture, settingsInputs } from "../support/reference";

const NOW = Date.parse("2026-10-15T15:00:00Z");
const DEVICE = "00000000000000aa";

const parse = (raw: unknown) => parseSettings(raw).document as SettingsDocument;
const bothKinds = () => parse(recordedInput<{ document: Doc }>("both-kinds").document);

const documents = (): [string, SettingsDocument][] => [
  ...settingsInputs().map(([name, raw]): [string, SettingsDocument] => [name, parse(raw)]),
  ["profiles", parse(fixture<{ document: Doc }>("inputs/profiles.json").document)],
  ["both-kinds", bothKinds()],
];

const firstId = (doc: SettingsDocument, list: string) =>
  ((doc as Doc)[list] as Doc[] | undefined)?.[0]?.id as string | undefined;

// What the store writes after the first shelf of each list is renamed.
async function saved(doc: SettingsDocument): Promise<Doc> {
  const environment = manualEnvironment(NOW);
  const written: Doc[] = [];
  const backend = scriptedBackend({
    get_settings: () => doc,
    set_settings: ({ settings }) => written.push(settings as Doc) > 0,
  });
  const store = createSettingsStore({
    backend,
    environment,
    isActingCopy: () => true,
    deviceId: () => DEVICE,
  });
  await store.start();
  const commands = shelfCommands({ store, environment: { random: () => 0.5 } });
  for (const list of ["shelves", "smartShelves"]) {
    const id = firstId(doc, list);
    if (id) await commands.change(id, { title: `Renamed in ${list}` });
  }
  if (written.length === 0) await store.save(store.current() as SettingsDocument);
  store.stop();
  return written.at(-1) as Doc;
}

async function written() {
  const all = documents();
  const stored: Doc[] = [];
  for (const [, doc] of all) stored.push(await saved(doc));
  const kept = sanitizeInBackend(stored);
  return all.map(([name], i) => ({
    name,
    saved: stored[i],
    sanitized: kept[i],
    exported: buildBundle(stored[i] as SettingsDocument),
  }));
}

// Another device's copy of the document with both kinds: a shelf and a smart shelf renamed
// later, a smart shelf deleted there, and one only it has.
function otherDevice(local: SettingsDocument): SettingsDocument {
  const doc = local as Doc;
  const later = (s: Doc, title: string): Doc => ({ ...s, title, updatedAt: NOW - 1000 });
  const renamed = (list: string, id: string) =>
    (doc[list] as Doc[]).map((s) => (s.id === id ? later(s, `${id} there`) : s));
  const there: Doc = {
    ...doc,
    shelves: renamed("shelves", "twin"),
    smartShelves: [
      ...renamed("smartShelves", "m-every").filter((s) => s.id !== "m-spare"),
      { id: "m-there", title: "Only there", mode: "on_deck", updatedAt: NOW - 500 },
    ],
    syncTombstones: { "m-spare": NOW - 2000 },
    preferencesUpdatedAt: NOW - 100,
  };
  return there as SettingsDocument;
}

function merged() {
  const cases = fixture<{
    cases: { id: string; local: Doc; remote: Doc; opts?: { scalars?: "auto" | "keepLocal" } }[];
  }>("inputs/sync-merge.json").cases;
  const local = bothKinds();
  return [
    ...cases.map((c) => ({
      id: c.id,
      merged: mergeSettings(c.local, c.remote, { scalars: c.opts?.scalars, now: NOW }),
    })),
    { id: "both-kinds", merged: mergeSettings(local, otherDevice(local), { now: NOW }) },
  ];
}

function profile() {
  const doc = bothKinds();
  const [kept] = (doc as Doc).profiles as Profile[];
  return { snapshot: takeSnapshot(doc), applied: appliedDocument(doc, kept as Profile) };
}

describe("the documents, as recorded", () => {
  it("saves, sanitizes and exports each document the same", async () => {
    for (const record of await written())
      await expect(recordedText(record)).toMatchFileSnapshot(
        recordedFile(`documents/${record.name}`),
      );
  });

  it("merges another device's copy the same", async () => {
    await expect(recordedText(merged())).toMatchFileSnapshot(recordedFile("merge"));
  });

  it("takes and applies a profile's snapshot the same", async () => {
    await expect(recordedText(profile())).toMatchFileSnapshot(recordedFile("profile"));
  });
});
