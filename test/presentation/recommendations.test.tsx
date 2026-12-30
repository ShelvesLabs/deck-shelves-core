// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../i18n/en-US.json";
import type { AppMenuContext, AppMenuEntry, Toast } from "../../src/ports";
import type { Doc } from "../../src/settings/values";
import { recordingLog } from "../support/fakes";
import { recommendationWhy, recommends } from "../../src/presentation/recommendation-why";
import { byName, drawHome } from "../support/rows";

const t = en as Record<string, string>;
const RECOMMENDED = byName("r", { source: { type: "external", sourceId: "recommended" } });

let open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const h of open) await h.close();
  open = [];
});

// `ownMenu` leaves the place without a game menu, so the core draws its own.
async function draw(fields: Doc = {}, ownMenu = false) {
  let given: ((context: AppMenuContext) => readonly AppMenuEntry[]) | undefined;
  const toasts: Toast[] = [];
  const appMenu = {
    entries(provider: typeof given) {
      given = provider;
      return () => {};
    },
  };
  const h = await drawHome(
    { enabled: true, interfaceLevel: "normal", shelves: [RECOMMENDED, byName("a")], ...fields },
    {
      ports: {
        notifications: { toast: (toast: Toast) => void toasts.push(toast), log: recordingLog() },
        appMenu: ownMenu ? undefined : appMenu,
      },
    },
  );
  open.push(h);
  const api = h.start.activation?.runtime.global.api;
  api?.registerRecommendationProvider({
    id: "club",
    displayName: "Club",
    resolve: async () => [
      { appid: 102, score: 0.9, reason: "Your club plays it", provenance: "Club rank" },
      { appid: 105, score: 0.4 },
    ],
  });
  await h.flush(8);
  const menu = (shelfId: string, appId: number) =>
    given?.({ appId, card: { shelfId, index: 0 } }) ?? [];
  return { h, toasts, menu };
}

const flat = (entries: readonly AppMenuEntry[]): AppMenuEntry[] =>
  entries.flatMap((e) => [e, ...flat(e.children ?? [])]);
const find = (entries: readonly AppMenuEntry[], id: string) =>
  flat(entries).find((e) => e.id === id);

describe("a Recommended shelf", () => {
  it("holds the providers' games, the highest score first", async () => {
    const { h } = await draw({ shelves: [{ ...RECOMMENDED, sort: undefined }] });
    expect(h.cards("r").map((c) => Number(c.dataset.appid))).toEqual([102, 105]);
  });

  it("says why on the focused card's status line, while that option is on", async () => {
    const on = await draw();
    expect(on.h.card("r", 102).querySelector(".ds-card-status-why")?.textContent).toBe(
      "Your club plays it",
    );
    expect(on.h.card("r", 105).textContent).toContain(
      t.recommended_by?.replace("{{from}}", "Club"),
    );
    const off = await draw({ recommendationWhyOnCard: false });
    expect(off.h.card("r", 102).querySelector(".ds-card-status-why")).toBeNull();
  });

  it("starts the game menu with the reason and Not now, which puts the game off", async () => {
    const { h, toasts, menu } = await draw();
    const entries = menu("r", 102);
    expect(entries.slice(0, 2).map((e) => e.id)).toEqual(["ds-card-reason", "ds-card-snooze"]);
    expect(entries[0]).toMatchObject({ label: "Your club plays it · Club", disabled: true });
    expect(find(entries, "ds-card-snooze")?.children?.map((e) => e.label)).toEqual([
      t.not_now_day,
      t.not_now_week,
      t.not_now_month,
      t.not_now_never,
    ]);
    const spans = find(entries, "ds-card-snooze")?.children ?? [];
    expect(spans.filter((e) => e.initial).map((e) => e.id)).toEqual(["ds-card-snooze-week"]);
    expect(find(menu("a", 102), "ds-card-snooze")).toBeUndefined();
    await act(async () => find(entries, "ds-card-snooze-week")?.onSelect?.());
    await h.flush(8);
    expect(h.cards("r").map((c) => Number(c.dataset.appid))).not.toContain(102);
    expect(toasts.at(-1)).toMatchObject({ durationMs: 5000 });
    await act(async () => toasts.at(-1)?.onActivate?.());
    await h.flush(8);
    expect(h.cards("r").map((c) => Number(c.dataset.appid))).toContain(102);
  });

  it("marks 1 week in Not now of its own menu as where the focus starts", async () => {
    const { h } = await draw({}, true);
    await h.press(h.card("r", 102), "START");
    const initial = () => [...h.container.querySelectorAll("[data-sh-initial]")];
    expect(initial()).toEqual([]);
    const snooze = h.container.querySelector('[data-sh-branch="ds-card-snooze"]');
    if (snooze) await h.press(snooze, "OK");
    expect(initial().map((el) => el.textContent)).toEqual([t.not_now_week]);
  });

  it("leaves the reason out of the menu when that option is off", async () => {
    const { menu } = await draw({ recommendationWhyInMenu: false });
    expect(menu("r", 102)[0]?.id).toBe("ds-card-snooze");
  });

  it("explains any game on any shelf from the menu, with what its provider said", async () => {
    const { h, menu } = await draw();
    const why = find(menu("r", 102), "ds-card-why");
    expect(why?.label).toBe(t.menu_why_here);
    await act(async () => why?.onSelect?.());
    await h.flush(8);
    const text = document.body.textContent ?? "";
    expect(text).toContain(t.why_shown?.replace("{{place}}", "1"));
    expect(text).toContain(t.why_stage_source);
    expect(text).toContain("Club rank");
    expect(find(menu("a", 101), "ds-card-why")).toBeDefined();
  });
});

describe("the badges on the cards", () => {
  it("draws what a provider gives, from an integration left on", async () => {
    const { h } = await draw();
    h.start.activation?.runtime.global.api.registerBadgeProvider({
      id: "club.badges",
      displayName: "Club badges",
      resolve: async (ids) => ids.map((appid) => ({ appid, label: `#${appid}`, tone: "positive" })),
    });
    await h.flush(8);
    await act(async () => {
      await h.env.advance(100);
    });
    await h.flush(8);
    expect(h.card("a", 101).querySelector(".ds-card-tags")?.textContent).toBe("#101");
  });
});

describe("the three places that say why", () => {
  const why = { why: (appId: number) => (appId === 1 ? { reason: "Short" } : undefined) } as never;
  const say = (doc: Doc, shelf: Doc, place: Parameters<typeof recommendationWhy>[3]) =>
    recommendationWhy(why, doc, shelf, place, (key) => key)?.(1);

  it("say it on the card and in the menu by default, in the hero only when turned on", () => {
    expect(say({}, RECOMMENDED, "recommendationWhyOnCard")).toBe("Short");
    expect(say({}, RECOMMENDED, "recommendationWhyInMenu")).toBe("Short");
    expect(say({}, RECOMMENDED, "recommendationWhyInHero")).toBeUndefined();
    expect(say({ recommendationWhyInHero: true }, RECOMMENDED, "recommendationWhyInHero")).toBe(
      "Short",
    );
    expect(say({}, byName("a"), "recommendationWhyOnCard")).toBeUndefined();
  });
});

describe("a shelf on the Recommended source", () => {
  const named = (sourceId: string) => ({ type: "builtin", sourceId });

  it("is one whose source, or a composite's child, names it", () => {
    expect(recommends(RECOMMENDED)).toBe(true);
    expect(recommends({ source: named("recommended") })).toBe(true);
    const composite = { type: "composite", sources: [named("pinned_games"), named("recommended")] };
    expect(recommends({ source: { type: "composite", sources: [composite] } })).toBe(true);
  });

  it("is not one that only mentions the id elsewhere", () => {
    expect(recommends({ title: "recommended", source: named("pinned_games") })).toBe(false);
    const filter = { condition: { filter: "custom", options: { sourceId: "recommended" } } };
    expect(recommends({ source: { type: "filter", filter } })).toBe(false);
  });
});
