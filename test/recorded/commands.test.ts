// Each shelf command given to both kinds of a document: its answer, its events and the lists it
// leaves.
import { describe, expect, it } from "vitest";
import type { SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { type ShelfCommands, type ShelfEvent, shelfCommands } from "../../src/shelves/commands";
import { recordedFile, recordedInput, recordedText } from "../support/recorded";

const idsOf = (doc: Doc, list: string) => ((doc[list] ?? []) as Doc[]).map((s) => String(s.id));
const all = { type: "tab", tab: "all" };

type Given = [string, (commands: ShelfCommands, doc: Doc) => Promise<unknown>];

const COMMANDS: Given[] = [
  ["change a shelf", (c) => c.change("s-couch", { title: "Sofa" })],
  ["change a smart shelf", (c) => c.change("m-deck", { limit: 12 })],
  ["change the id both lists hold", (c) => c.change("twin", { title: "Twin, renamed" })],
  ["hide a shelf", (c) => c.toggleHidden("s-played")],
  ["hide a smart shelf", (c) => c.toggleHidden("m-every")],
  ["flip a smart shelf's switch", (c) => c.toggle("m-every", "highlightFirst")],
  ["add a game to a shelf", (c) => c.addGame("s-couch", 1001)],
  ["add a game to a smart shelf", (c) => c.addGame("m-deck", 1001)],
  ["remove a game from a shelf", (c) => c.removeGame("s-couch", 1001)],
  ["duplicate a shelf", (c) => c.duplicate("s-quick", "(copy)")],
  ["duplicate a smart shelf", (c) => c.duplicate("m-every", "(copy)")],
  ["add a shelf after another", (c) => c.add({ title: "New", source: all }, "s-couch")],
  ["add a shelf first", (c) => c.addFirst({ title: "First", source: all })],
  ["add a smart shelf", (c) => c.addSmart({ title: "New smart", mode: "on_deck" })],
  ["fold a shelf into another", (c) => c.compose("s-quick", "s-couch")],
  ["move a shelf down", (c) => c.move("s-couch", 1)],
  ["move a smart shelf up", (c) => c.moveSmart("m-deck", -1)],
  ["reorder the shelves", (c, doc) => c.reorder(idsOf(doc, "shelves").reverse())],
  ["reorder the smart shelves", (c, doc) => c.reorderSmart(idsOf(doc, "smartShelves").reverse())],
  ["remove a shelf", (c) => c.remove("s-plugin")],
  ["remove a smart shelf", (c) => c.remove("m-absent")],
  ["remove the id both lists hold", (c) => c.remove("twin")],
  ["remove it again", (c) => c.remove("twin")],
  ["reset the smart shelves", (c) => c.reset("smart")],
  ["reset the shelves", (c) => c.reset("shelves")],
];

function harness() {
  let shown = recordedInput<{ document: SettingsDocument }>("both-kinds").document;
  let drawn = 0;
  const commands = shelfCommands({
    store: {
      current: () => shown,
      async save(next) {
        shown = next;
        return true;
      },
    },
    // A new id at each draw.
    environment: { random: () => (++drawn + 0.5) / 64 },
    snapshot: async () => {},
  });
  const events: ShelfEvent[] = [];
  commands.subscribe((e) => events.push(e));
  return { commands, events, doc: () => shown as Doc };
}

const left = (doc: Doc) => ({
  shelves: idsOf(doc, "shelves"),
  smartShelves: idsOf(doc, "smartShelves"),
  allShelvesOrder: doc.allShelvesOrder,
  alerts: idsOf(doc, "alerts"),
});

async function given() {
  const h = harness();
  const records = [];
  for (const [command, give] of COMMANDS) {
    h.events.length = 0;
    const answer = await give(h.commands, h.doc());
    records.push({ command, answer, events: [...h.events], ...left(h.doc()) });
    if (command === "reorder the smart shelves")
      records.push({ lists: { shelves: h.doc().shelves, smartShelves: h.doc().smartShelves } });
  }
  return records;
}

describe("the shelf commands, as recorded", () => {
  it("answer, tell and leave the lists the same", async () => {
    await expect(recordedText(await given())).toMatchFileSnapshot(recordedFile("commands"));
  });
});
