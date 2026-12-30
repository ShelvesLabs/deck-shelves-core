import { describe, expect, it } from "vitest";
import {
  applyPack,
  packById,
  packCommands,
  type PackRecord,
  PACKS,
  previewPack,
  recommendedPacks,
  undoPack,
  withDefaultShelves,
} from "../../src/editor/packs";
import { templateById } from "../../src/editor/templates";
import type { SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";

const titles = {
  template: (tpl: { title: string }) => `T:${tpl.title}`,
  recipe: (r: string) => `R:${r}`,
};
let n = 0;
const random = () => (++n * 0.123456) % 1;

const FAVORITES = { id: "fav", source: { type: "tab", tab: "favorites" } };

describe("the packs", () => {
  it("are the nine of the reference, by group", () => {
    expect(PACKS.map((p) => [p.id, p.group])).toEqual([
      ["essential", "quick"],
      ["steam_and_nonsteam", "quick"],
      ["backlog_rescue", "pack"],
      ["portable_deck", "pack"],
      ["rediscover", "pack"],
      ["living_room", "pack"],
      ["frame", "device"],
      ["machine", "device"],
      ["stream", "device"],
    ]);
    expect(packById("essential")?.templates).toEqual(["favorites", "recent", "recently_added"]);
  });

  it("preview, apply in one document and undo the living room", () => {
    const doc: Doc = {
      enabled: false,
      shelves: [FAVORITES],
      smartShelvesEnabled: false,
      shelfHeroBackground: true,
    };
    const pack = packById("living_room");
    if (!pack) throw new Error("no living room pack");
    const preview = previewPack(doc, pack);
    expect(preview.shelves.map((s) => [s.templateId, s.already])).toEqual([
      ["favorites", true],
      ["recent", false],
    ]);
    expect(preview.recipes.map((r) => r.already)).toEqual([false, false]);
    expect(preview.settings.map((c) => c.key)).toEqual([
      "globalHeroEnabled",
      "globalFullPageShelf",
      "globalHighlightFirst",
      "globalEnableLogo",
      "smartShelvesEnabled",
    ]);
    const next = applyPack(doc, pack, titles, random, 1234) as Doc;
    expect(next.enabled).toBe(true);
    expect((next.shelves as Doc[]).map((s: Doc) => s.title)).toEqual([
      "T:template_recent",
      undefined,
    ]);
    expect((next.shelves as Doc[])[0].source).toEqual(templateById("recent")?.source);
    expect((next.smartShelves as Doc[]).map((s: Doc) => [s.mode, s.title])).toEqual([
      ["long_session", "R:long_session"],
      ["deck_picks", "R:deck_picks"],
    ]);
    expect(next.lastSetupApply).toMatchObject({
      packId: "living_room",
      at: 1234,
      prevSettings: { enabled: false, smartShelvesEnabled: false, globalHeroEnabled: undefined },
    });
    const back = undoPack(next, next.lastSetupApply as PackRecord);
    expect(back.shelves).toEqual([FAVORITES]);
    expect(back.smartShelves).toEqual([]);
    expect(back.enabled).toBe(false);
    expect(back.lastSetupApply).toBeUndefined();
  });

  it("put a pack's new shelves on top, in the order of its review", () => {
    const pack = packById("essential");
    if (!pack) throw new Error("no essential pack");
    const next = applyPack({ shelves: [FAVORITES] }, pack, titles, random, 1) as Doc;
    expect((next.shelves as Doc[]).map((s) => s.title)).toEqual([
      "T:template_recent",
      "T:template_recently_added",
      undefined,
    ]);
    expect((next.lastSetupApply as PackRecord).addedShelfIds).toEqual(
      (next.shelves as Doc[]).slice(0, 2).map((s) => String(s.id)),
    );
  });

  it("recommend essential without shelves and the packs a suggestion names", () => {
    expect(recommendedPacks([], false)).toEqual(["essential"]);
    expect(
      recommendedPacks([{ templateId: "never_played" }, { smartMode: "travel_mode" }], true),
    ).toEqual(["backlog_rescue", "portable_deck"]);
  });

  it("add the default shelves first, without their sorts", () => {
    const next = withDefaultShelves({ shelves: [FAVORITES] }, (tpl) => tpl.id, random);
    expect(next.enabled).toBe(true);
    expect((next.shelves as Doc[]).map((s) => s.title)).toEqual([
      "recently_added",
      "recent",
      "favorites",
      undefined,
    ]);
    expect((next.shelves as Doc[]).some((s) => "sort" in s)).toBe(false);
  });

  it("save once per command, and nothing for an unknown pack, an undo without a record or a seen flag", async () => {
    let doc: Doc | undefined = { shelves: [] };
    const saves: Doc[] = [];
    const store = {
      current: () => doc as SettingsDocument | undefined,
      save: async (next: SettingsDocument) => {
        saves.push(next);
        doc = next;
        return true;
      },
    };
    const commands = packCommands(store, random, () => 5);
    expect(await commands.apply("nope", titles)).toBe(false);
    expect(await commands.undo()).toBe(false);
    expect(await commands.apply("essential", titles)).toBe(true);
    expect(await commands.markSeen("setupWizardSeen")).toBe(true);
    expect(await commands.markSeen("setupWizardSeen")).toBe(false);
    expect(await commands.undo()).toBe(true);
    expect(saves).toHaveLength(3);
    expect(saves[2]?.shelves).toEqual([]);
  });
});
