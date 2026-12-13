// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import { fakeLibrary } from "../support/library";
import { THURSDAY_3PM } from "../support/kit";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

const DAY = 86_400_000;
const SETTINGS = "/deck-shelves/settings";

function libraryOf(opening: boolean) {
  const opened: number[] = [];
  const library = fakeLibrary([
    { appId: 10, name: "Alpha", kind: "game", installed: true, lastPlayed: THURSDAY_3PM - DAY },
    { appId: 20, name: "Bravo", kind: "game", installed: true },
  ]);
  return {
    opened,
    library: opening
      ? Object.assign(library, { openApp: (id: number) => opened.push(id) })
      : library,
  };
}

async function suggestions(opening = true) {
  const { library, opened } = libraryOf(opening);
  const p = await drawPanel(BASE, { pages: true, hostPage: true, ports: { library } });
  await p.drawPage(SETTINGS);
  await p.click(p.button(t("settings_card_suggestions_title"), p.page));
  await p.env.advance(100);
  await p.flush();
  const tile = (label: string) =>
    Array.from(p.page.querySelectorAll<HTMLElement>(".sh-tile")).find((el) =>
      el.textContent?.includes(label),
    );
  const openTile = async (label: string) => {
    const found = tile(label);
    if (!found) throw new Error(`no tile ${label}`);
    await p.click(found);
    await p.env.advance(100);
    await p.flush();
  };
  return { ...p, opened, tile, openTile };
}

const rowTitles = (root: ParentNode) =>
  Array.from(root.querySelectorAll(".sh-result-row__title, .sh-row__label")).map(
    (el) => el.textContent,
  );

describe("the discoveries in the Suggestions tab", () => {
  it("come first, one tile per discovery with games, the first game's reason under it", async () => {
    const p = await suggestions();
    const text = p.page.textContent ?? "";
    expect(text.indexOf(t("settings_discover_title"))).toBeLessThan(
      text.indexOf(t("settings_suggestions_desc")),
    );
    expect(p.tile(t("discovery_continue"))?.textContent).toContain(
      t("discovery_reason_played", { when: "yesterday" }),
    );
    expect(p.tile(t("discovery_unplayed"))).toBeDefined();
    expect(p.tile(t("discovery_short"))).toBeUndefined();
    await p.close();
  });

  it("open a dialog with the games and their reasons, and A on one opens its page", async () => {
    const p = await suggestions();
    await p.openTile(t("discovery_continue"));
    const dialog = p.dialog();
    expect(dialog.textContent).toContain(t("discovery_continue_desc"));
    expect(dialog.textContent).toContain(t("preview_count", { count: "1" }));
    const game = Array.from(dialog.querySelectorAll<HTMLElement>(".sh-result-row")).find((el) =>
      el.textContent?.includes("Alpha"),
    );
    if (!game) throw new Error(`no game row in: ${rowTitles(dialog).join(" | ")}`);
    await p.click(game);
    expect(p.opened).toEqual([10]);
    expect(document.body.textContent).not.toContain(t("discovery_continue_desc"));
    await p.close();
  });

  it("leave a game without action where the place cannot open its page", async () => {
    const p = await suggestions(false);
    await p.openTile(t("discovery_continue"));
    const game = p.dialog().querySelector<HTMLElement>(".sh-result-row");
    expect(game?.textContent).toContain("Alpha");
    if (game) await p.click(game);
    expect(p.dialog().textContent).toContain(t("discovery_continue_desc"));
    await p.close();
  });

  it("start a shelf or a saved filter of the discovery in the smart editor", async () => {
    const p = await suggestions();
    await p.openTile(t("discovery_continue"));
    await p.click(p.button(t("filter_create_shelf"), p.dialog()));
    const shelf = p.dialog().textContent ?? "";
    expect(shelf).not.toContain(t("discovery_continue_desc"));
    expect(p.dialog().querySelector("input")?.value).toBe(t("discovery_continue"));
    await p.close();
    const q = await suggestions();
    await q.openTile(t("discovery_continue"));
    await q.click(q.button(t("discovery_save_filter"), q.dialog()));
    expect(q.dialog().querySelector("input")?.value).toBe(t("discovery_continue"));
    await q.close();
  });
});
