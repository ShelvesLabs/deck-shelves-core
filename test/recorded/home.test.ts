// The Home over a document with both kinds of shelves and over the reference's documents: the
// rows in order, the smart shelves shown, the pins, the collapses and the hours it turns at.
import { describe, expect, it } from "vitest";
import { parseSettings, type SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { homeVisibility } from "../../src/visibility/home";
import { recordedFile, recordedInput, recordedText } from "../support/recorded";
import { settingsInputs } from "../support/reference";
import { liveRules } from "../support/rules";

const HALF_HOUR = 30 * 60_000;

// A Thursday afternoon and evening, a Saturday night and a Sunday morning.
const TIMES = [
  "2026-10-15T15:00:00Z",
  "2026-10-15T20:00:00Z",
  "2026-10-17T23:30:00Z",
  "2026-10-18T07:00:00Z",
];

const VARIANTS: [string, Doc][] = [
  ["as stored", {}],
  ["one list", { unifiedListEnabled: true }],
  ["smart shelves last", { smartShelvesAtBottom: true }],
  ["surprise me", { smartSurpriseMe: true, smartSurpriseMeCount: 3 }],
  ["smart shelves off", { smartShelvesEnabled: false }],
  ["collapse rules off", { autoCollapseEnabled: false }],
];

const bothKinds = () => recordedInput<{ document: Doc }>("both-kinds").document;

const listOf = (doc: Doc, list: string) => (doc[list] ?? []) as Doc[];

async function home(doc: Doc, at: string, docked: boolean) {
  const live = await liveRules({ externalDisplay: docked }, { now: Date.parse(at) });
  const turns: { at: string; shelves: string[] }[] = [];
  const view = homeVisibility({
    document: { current: () => doc as SettingsDocument, subscribe: () => () => {} },
    rules: live.rules,
    environment: live.env,
    onBoundary: (ids) =>
      turns.push({ at: new Date(live.env.clock.now()).toISOString(), shelves: [...ids] }),
  });
  const held = (test: (shelf: Doc) => boolean) =>
    Object.fromEntries(
      ["shelves", "smartShelves"].map((list) => [
        list,
        listOf(doc, list)
          .filter(test)
          .map((s) => s.id),
      ]),
    );
  const now = {
    order: view.order(),
    shown: [...view.smartShown()],
    pinned: held((s) => view.pinned(s)),
    collapsed: held((s) => view.collapsed(s)),
  };
  for (let half = 0; half < 48; half++) await live.env.advance(HALF_HOUR);
  view.teardown();
  await live.core.teardown();
  return { ...now, turns };
}

// Every variant at every time, docked and not.
const SCENES = VARIANTS.flatMap(([variant, more]) =>
  TIMES.flatMap((at) => [false, true].map((docked) => ({ variant, more, at, docked }))),
);

async function variants() {
  const records = [];
  for (const { variant, more, at, docked } of SCENES) {
    const seen = await home({ ...bothKinds(), ...more }, at, docked);
    records.push({ variant, at, docked, ...seen });
  }
  return records;
}

async function documents() {
  const records = [];
  for (const [name, raw] of settingsInputs()) {
    const doc = parseSettings(raw).document as Doc;
    records.push({ name, ...(await home(doc, TIMES[0] as string, false)) });
  }
  return records;
}

describe("the Home, as recorded", () => {
  it("orders, shows, pins and collapses a document with both kinds the same", async () => {
    await expect(recordedText(await variants())).toMatchFileSnapshot(recordedFile("home"));
  });

  it("orders each reference document the same", async () => {
    await expect(recordedText(await documents())).toMatchFileSnapshot(
      recordedFile("home-documents"),
    );
  });
});
