// A plugin over a document with both kinds of shelves: both lists as it reads them, the result of
// a shelf of each kind, and which list's listener hears a rename.
import type { PublicShelfResult } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { startWorld } from "../support/cases";
import { recordedFile, recordedInput, recordedText } from "../support/recorded";

const FOLLOWED = ["s-couch", "s-quick", "s-hours", "twin", "m-every", "m-absent", "nobody"];

function start() {
  let doc = recordedInput<{ document: Doc }>("both-kinds").document;
  const heard = new Set<() => void>();
  const { env, core } = startWorld(
    {},
    {
      current: () => doc as never,
      subscribe(listener) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
  );
  const rename = (list: string, id: string, title: string) => {
    const entries = (doc[list] as Doc[]).map((s) => (s.id === id ? { ...s, title } : s));
    doc = { ...doc, [list]: entries };
    for (const listener of [...heard]) listener();
  };
  return { env, core, api: core.runtime.global.api, rename };
}

async function read() {
  const { env, core, api, rename } = start();
  const lists = { shelves: api.getShelves(), smartShelves: api.getSmartShelves() };
  const results: Record<string, PublicShelfResult | null> = {};
  for (const id of FOLLOWED) api.subscribeShelfResult(id, () => {});
  for (let turn = 0; turn < 20; turn++) await env.advance(0);
  for (const id of FOLLOWED) results[id] = api.getShelfResult(id);
  const told = { shelves: 0, smartShelves: 0 };
  api.subscribeShelves(() => told.shelves++);
  api.subscribeSmartShelves(() => told.smartShelves++);
  const renames = [];
  for (const [list, id] of [
    ["smartShelves", "m-deck"],
    ["shelves", "s-couch"],
    ["smartShelves", "twin"],
    ["shelves", "twin"],
  ] as const) {
    rename(list, id, `${id}, renamed`);
    renames.push({ list, id, told: { ...told } });
  }
  const after = { shelves: api.getShelves(), smartShelves: api.getSmartShelves() };
  await core.teardown();
  return { lists, results, renames, after };
}

describe("the API's shelf reads, as recorded", () => {
  it("answer both lists and a result the same, and tell each list's listener alone", async () => {
    await expect(recordedText(await read())).toMatchFileSnapshot(recordedFile("api"));
  });
});
