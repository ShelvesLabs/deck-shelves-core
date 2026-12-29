// The templates and the drafts they open, against the 3.4.2 templates as that line stored them.
import { describe, expect, it } from "vitest";
import {
  blankShelfDraft,
  coveredTemplates,
  LANGUAGE_TEMPLATES,
  DEFAULT_TEMPLATES,
  offeredSmartTemplates,
  offeredTemplates,
  ONLINE_TEMPLATES,
  SHELF_TEMPLATES,
  shelfDraftOf,
  smartDraftOf,
  sourceForOrigin,
  sourceSignature,
  TEMPLATE_CATEGORIES,
  templateById,
} from "../../src/editor/templates";
import { convertTrees } from "../../src/settings/convert";
import type { Doc } from "../../src/settings/values";

const item = (type: string, params: Doc = {}) => ({ type, inverted: false, params });
const group = (...items: Doc[]) => ({ mode: "and", items });
const grouped = (sort: string, ...items: Doc[]) => ({
  type: "filter",
  filter: { filterGroup: group(...items), sort },
});

// The 3.4.2 templates' sources as that line wrote them.
const REFERENCE: Readonly<Record<string, Doc>> = {
  favorites: { type: "tab", tab: "favorites" },
  recent: { type: "filter", filter: { sort: "recent" } },
  installed: { type: "filter", filter: { installed: true, sort: "alphabetical" } },
  most_played: { type: "filter", filter: { sort: "playtime" } },
  recently_added: { type: "filter", filter: { sort: "added" } },
  awaiting_update: {
    type: "filter",
    filter: { installed: true, updatePending: true, sort: "alphabetical" },
  },
  non_steam: { type: "filter", filter: { nonSteam: true, sort: "recent" } },
  long_session: {
    type: "filter",
    filter: { installed: true, minPlaytimeMinutes: 180, sort: "playtime" },
  },
  steam_cloud: grouped("alphabetical", item("cloudAvailable")),
  deck_verified: grouped("alphabetical", item("deviceCompatibility", { levels: ["verified"] })),
  vr_games: grouped("recent", item("vrSupport", { levels: ["only", "supported"] })),
  vr_only: grouped("alphabetical", item("vrSupport", { levels: ["only"] })),
  top_reviewed: { type: "filter", filter: { sort: "review_score" } },
  never_played: { type: "filter", filter: { maxPlaytimeMinutes: 0, sort: "alphabetical" } },
  deck_playable: grouped("alphabetical", item("deviceCompatibility", { levels: ["playable"] })),
  local_multiplayer: grouped("alphabetical", item("multiplayerType", { kind: "local" })),
  local_coop: grouped("alphabetical", item("multiplayerType", { kind: "local_coop" })),
  local_versus: grouped("alphabetical", item("multiplayerType", { kind: "local_versus" })),
  borrowed_games: grouped("alphabetical", item("familySharing")),
  wishlist: { type: "wishlist" },
  wishlist_on_sale: {
    type: "wishlist",
    childFilter: group(item("discount", { minDiscount: 1, maxDiscount: 99 })),
  },
  free_wishlist: {
    type: "wishlist",
    childFilter: group(item("discount", { minDiscount: 100, maxDiscount: 100 })),
  },
  free_now: {
    type: "store",
    childFilter: group(item("discount", { minDiscount: 100, maxDiscount: 100 })),
  },
};

const converted = (source: Doc) =>
  (convertTrees({ shelves: [{ id: "x", source }] }).shelves as { source: Doc }[])[0]?.source;
const random = () => 0.5;

describe("the shelf templates", () => {
  it("hold the reference's sources, in the condition form the document stores", () => {
    const all = [...SHELF_TEMPLATES, ...ONLINE_TEMPLATES];
    expect(all.map((t) => t.id)).toEqual(Object.keys(REFERENCE));
    for (const tpl of all) expect(tpl.source).toEqual(converted(REFERENCE[tpl.id] as Doc));
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    for (const tpl of all) {
      expect(TEMPLATE_CATEGORIES).toContain(tpl.category);
      expect(tpl.title).toBe(`template_${tpl.id}`);
    }
  });

  it("offer the online ones last, only while online is on", () => {
    expect(offeredTemplates(false).some((t) => t.category === "online")).toBe(false);
    expect(
      offeredTemplates(true)
        .slice(-4)
        .map((t) => t.id),
    ).toEqual(["wishlist", "wishlist_on_sale", "free_wishlist", "free_now"]);
    expect(templateById("free_now")?.sort).toBe("original_price_high");
  });

  it("give favorites, recent and recently added as the defaults", () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.id)).toEqual(["favorites", "recent", "recently_added"]);
  });
});

describe("the templates on the user's language", () => {
  const ids = (online: boolean) => offeredTemplates(online).map((t) => t.id);
  const spoken = (options: Doc) => ({
    type: "filter",
    filter: {
      sort: "alphabetical",
      condition: {
        match: "all",
        conditions: [{ filter: "gameLanguage", options: { language: "current", ...options } }],
      },
    },
  });

  it("come before the online ones: one while online is off, the three while it is on", () => {
    expect(ids(false).at(-1)).toBe("my_language");
    expect(ids(false)).not.toContain("my_language_audio");
    expect(ids(true).slice(-7, -4)).toEqual([
      "my_language",
      "my_language_audio",
      "my_language_subtitles",
    ]);
  });

  it("hold one condition each on the language Steam is in, by status, sorted by name", () => {
    expect(LANGUAGE_TEMPLATES.map((t) => [t.id, t.category, t.source])).toEqual([
      [
        "my_language",
        "status",
        spoken({ interface: true, subtitles: true, audio: true, match: "any" }),
      ],
      ["my_language_audio", "status", spoken({ audio: true })],
      ["my_language_subtitles", "status", spoken({ subtitles: true })],
    ]);
    for (const tpl of LANGUAGE_TEMPLATES) expect(templateById(tpl.id)).toBe(tpl);
  });

  it("count as covered each by a shelf on its own kinds of support", () => {
    const shelfOn = (id: string) => ({ source: templateById(id)?.source });
    expect(coveredTemplates([shelfOn("my_language")], [])).toEqual(["my_language"]);
    expect(coveredTemplates([shelfOn("my_language_audio")], [])).toEqual(["my_language_audio"]);
    const both = [shelfOn("my_language_subtitles"), shelfOn("my_language")];
    expect(coveredTemplates(both, []).sort()).toEqual(["my_language", "my_language_subtitles"]);
  });
});

describe("the origin of a play-together template", () => {
  const coop = templateById("local_coop");
  if (!coop) throw new Error("no template");
  const kind = { filter: "multiplayerType", options: { kind: "local_coop" } };
  const borrowed = { filter: "familySharing", options: {} };

  it("asks for the three local ones and none of the others", () => {
    expect(SHELF_TEMPLATES.filter((t) => t.chooseOrigin).map((t) => t.id)).toEqual([
      "local_multiplayer",
      "local_coop",
      "local_versus",
    ]);
  });

  it("is the template itself from the library, borrowed games added only when asked", () => {
    expect(sourceForOrigin(coop, "library")).toEqual(coop.source);
    expect(sourceForOrigin(coop, "library", true)).toEqual({
      type: "filter",
      filter: { sort: "alphabetical", condition: { match: "all", conditions: [kind, borrowed] } },
    });
  });

  it("reads the Store by the same condition, and joins both with the borrowed in the library part", () => {
    const condition = { match: "all", conditions: [kind] };
    expect(sourceForOrigin(coop, "store", true)).toEqual({ type: "store", childFilter: condition });
    expect(sourceForOrigin(coop, "both", true)).toEqual({
      type: "composite",
      combine: "union",
      sources: [
        {
          type: "filter",
          filter: {
            sort: "alphabetical",
            condition: { match: "all", conditions: [kind, borrowed] },
          },
        },
        { type: "store", childFilter: condition, excludeOwned: true },
      ],
    });
  });
});

describe("the drafts a template opens", () => {
  it("start a new shelf with the template's source and sort, and a blank one with its tab to pick", () => {
    const sale = templateById("wishlist_on_sale");
    if (!sale) throw new Error("no template");
    const draft = shelfDraftOf("On sale", sale.source, random, sale.sort);
    expect(draft).toMatchObject({
      title: "On sale",
      enabled: true,
      hidden: false,
      limit: 20,
      source: sale.source,
      sort: "discount_high",
    });
    expect(draft.id).toMatch(/^s_[0-9a-f]+$/);
    expect(blankShelfDraft("New shelf", random)).toMatchObject({
      source: { type: "tab", tab: "" },
      title: "New shelf",
    });
    expect("sort" in blankShelfDraft("New shelf", random)).toBe(false);
  });

  it("start a smart shelf with hidden games left out, and the recipe's hours or overlay", () => {
    const hidden = {
      match: "all",
      conditions: [{ filter: "hidden", options: { mode: "exclude" } }],
    };
    expect(smartDraftOf("daily_pick", "Daily", random)).toMatchObject({
      mode: "daily_pick",
      condition: hidden,
    });
    expect(smartDraftOf("spare_time", "Spare", random).visibleHours).toHaveLength(3);
    expect(smartDraftOf("friends_playing", "Friends", random)).toMatchObject({
      friendsPlayingOverlay: true,
      friendsPlayingOverlayRecent: true,
    });
  });

  it("offer the smart templates in order, friends playing only while online is on", () => {
    expect(offeredSmartTemplates(true)).toHaveLength(29);
    expect(offeredSmartTemplates(false).map((t) => t.recipe)).not.toContain("friends_playing");
    expect(offeredSmartTemplates(false)[0]).toEqual({ recipe: "daily_pick", category: "time" });
  });
});

describe("the templates a document covers", () => {
  it("match a shelf whatever its sort, and the recipes its smart shelves use", () => {
    const recentByPlaytime = { source: { type: "filter", filter: { sort: "playtime" } } };
    expect(sourceSignature(recentByPlaytime.source)).toBe(
      sourceSignature(templateById("recent")?.source),
    );
    const covered = coveredTemplates([recentByPlaytime], ["quick_play"]);
    expect(covered).toEqual(expect.arrayContaining(["recent", "quick_play"]));
  });

  it("tell the local templates and the playtime ones apart", () => {
    const signatures = [
      "local_multiplayer",
      "local_coop",
      "local_versus",
      "long_session",
      "never_played",
      "installed",
    ].map((id) => sourceSignature(templateById(id)?.source));
    expect(new Set(signatures).size).toBe(signatures.length);
    const covered = coveredTemplates([{ source: converted(REFERENCE.never_played as Doc) }], []);
    expect(covered).toEqual(["never_played"]);
  });
});
