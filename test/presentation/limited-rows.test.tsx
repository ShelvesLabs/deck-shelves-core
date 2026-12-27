// @vitest-environment jsdom
// A shelf whose unlimited flag is off or holds a value that is dropped draws as one without it,
// over the reference's documents and the one with both kinds of shelves.
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { type CanonicalShelf, canonicalShelves } from "../../src/shelves/canonical";
import { requestKey } from "../../src/shelves/reads";
import { worldLibrary } from "../support/library";
import { recordedInput } from "../support/recorded";
import { fixture, settingsInputs } from "../support/reference";
import { byName, drawHome, games } from "../support/rows";

const LISTS = ["shelves", "smartShelves"] as const;
const isDocument = (raw: unknown): raw is Doc =>
  LISTS.some((list) => Array.isArray((raw as Doc | null)?.[list]));

const documents: [string, Doc][] = [
  ...settingsInputs().map(([name, raw]): [string, unknown] => [name, raw]),
  ["profiles", fixture<{ document: Doc }>("inputs/profiles.json").document] as [string, unknown],
  ["both kinds", recordedInput<{ document: Doc }>("both-kinds").document] as [string, unknown],
].filter((entry): entry is [string, Doc] => isDocument(entry[1]));

const entriesOf = (doc: Doc, list: string) => (Array.isArray(doc[list]) ? doc[list] : []) as Doc[];

// The document with the flag at a value on every shelf of both lists, shown and expanded.
function flagged(doc: Doc, unlimited: unknown): Doc {
  const flag = unlimited === undefined ? {} : { unlimited };
  const lists = LISTS.map((list) => [
    list,
    entriesOf(doc, list).map((shelf) => (shelf ? { ...shelf, ...flag } : shelf)),
  ]);
  const shown = { enabled: true, smartShelvesEnabled: true, autoCollapseEnabled: false };
  return { ...doc, ...shown, ...Object.fromEntries(lists) };
}

// Each row's items in order, each with what is mounted in its place: a card, an end card or a slot.
const rowsOf = (home: HTMLElement) =>
  Array.from(home.querySelectorAll<HTMLElement>(".ds-shelf")).map((row) => ({
    id: row.dataset.shelfid,
    items: Array.from(row.querySelectorAll<HTMLElement>(".ds-card-box")).map((box) => [
      box.dataset.dsItem,
      box.firstElementChild?.className,
    ]),
  }));

async function drawn(doc: Doc) {
  const h = await drawHome(doc, { ports: { library: worldLibrary() } });
  await h.flush(8);
  const current = h.start.features?.store.current() as Doc;
  const requests = canonicalShelves(current).map((s: CanonicalShelf) => requestKey(s, false, ""));
  const rows = rowsOf(h.container);
  await h.close();
  return { requests, rows };
}

describe("a limited shelf", () => {
  it.each(documents)("draws %s the same with the flag off, dropped or unset", async (_, doc) => {
    const unset = await drawn(flagged(doc, undefined));
    expect(await drawn(flagged(doc, false))).toEqual(unset);
    expect(await drawn(flagged(doc, "yes"))).toEqual(unset);
  });

  it("has rows with games of both kinds in what is compared", async () => {
    const both = documents.at(-1)?.[1] as Doc;
    const { rows } = await drawn(flagged(both, false));
    const filled = rows.filter((row) => row.items.length > 0).map((row) => row.id);
    for (const list of LISTS)
      expect(entriesOf(both, list).some((s) => filled.includes(String(s.id)))).toBe(true);
  });

  it("mounts the same cards of fifty and holds the rest as slots", async () => {
    for (const unlimited of [undefined, false]) {
      const h = await drawHome(
        { enabled: true, shelves: [byName("a", { limit: 50, hideSeeMore: true, unlimited })] },
        { apps: games(60) },
      );
      const row = h.shelfOf("a");
      expect(row.querySelectorAll(".ds-card-box")).toHaveLength(50);
      expect([h.cards("a").length, 50 - h.cards("a").length]).toEqual([16, 34]);
      await h.close();
    }
  });
});
