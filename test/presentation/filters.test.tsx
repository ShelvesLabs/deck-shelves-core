// @vitest-environment jsdom
// The panel's saved filter sections, the filter dialog and a filter's preview, over the kit's fakes.
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const installed = { match: "all", conditions: [{ filter: "installed" }] };
const library = () =>
  fakeLibrary(
    games(8, (i) => ({ installed: i < 3 })),
    { collections: [{ id: "c1", name: "Faves", appIds: [101, 102] }] },
  );

async function withFilters(fields: Doc = {}) {
  const p = await drawPanel(
    { ...BASE, schemaVersion: 3, ...fields },
    { ports: { library: library() } },
  );
  await p.openAll();
  const resolve = async () => {
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
  };
  const section = (title: string) =>
    Array.from(p.container.querySelectorAll<HTMLElement>(".sh-collapsible")).find((s) =>
      s.querySelector(".sh-collapsible__header")?.textContent?.includes(title),
    ) as HTMLElement;
  const rowsOf = (title: string) =>
    Array.from(section(title).querySelectorAll<HTMLElement>(".ds-nameplate"));
  const menu = async (title: string, n = 0) => {
    await p.click(rowsOf(title)[n]?.querySelector(`[aria-label="${t("actions")}"]`) as HTMLElement);
  };
  const pick = async (label: string) => {
    const item = Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']")).find(
      (e) => e.textContent?.trim() === label,
    );
    if (!item) throw new Error(`no entry ${label}`);
    await p.click(item);
  };
  const entries = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']")).map((e) =>
      e.textContent?.trim(),
    );
  const options = async (row: string) => {
    const label = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label")).find(
      (el) => el.textContent === row,
    );
    await p.click(label?.closest<HTMLElement>("[aria-haspopup]") as HTMLElement);
    return Array.from(document.querySelectorAll<HTMLElement>("[role='option']")).map((o) =>
      o.textContent?.replace("✓", "").trim(),
    );
  };
  return { ...p, resolve, section, rowsOf, menu, pick, entries, options };
}

const FILTERS = t("saved_filters_section");
const SMART = t("saved_smart_filters_section");

describe("the saved filter sections", () => {
  it("draw nothing until a filter is saved, then the new entry and a row per filter with its summary", async () => {
    const p = await withFilters();
    expect(p.text()).not.toContain(FILTERS);
    expect(p.text()).not.toContain(SMART);
    await p.close();
    const smart = await withFilters({
      savedSmartFilters: [{ id: "s", name: "S", mode: "quick_play" }],
    });
    expect(smart.text()).not.toContain(FILTERS);
    expect(smart.button(t("filter_new_smart"), smart.section(SMART))).toBeTruthy();
    await smart.close();

    const q = await withFilters({
      savedFilters: [
        { id: "a", name: "A" },
        { id: "b", name: "B", condition: installed },
        { id: "c", name: "C", condition: { match: "any", conditions: [] } },
      ],
    });
    const rows = q.rowsOf(FILTERS);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector(".ds-nameplate__summary")?.textContent).toBe(
      t("filter_summary_all"),
    );
    expect(rows[1]?.querySelector(".ds-nameplate__summary")?.textContent).not.toBe("");
    expect(q.button(t("filter_new"), q.section(FILTERS))).toBeTruthy();
    await q.close();
  });

  it("give each row its seven entries in order, then Share", async () => {
    const p = await withFilters({ savedFilters: [{ id: "a", name: "A" }] });
    await p.menu(FILTERS);
    expect(p.entries()).toEqual([
      t("filter_edit"),
      t("filter_preview"),
      t("filter_create_shelf"),
      t("filter_duplicate"),
      t("saved_filter_rename"),
      t("saved_filter_delete"),
      t("alert_add"),
      t("share_action"),
      t("cancel"),
    ]);
    await p.close();
  });

  it("duplicate a filter right after it, and delete one, each with its toast", async () => {
    const p = await withFilters({
      savedFilters: [
        { id: "a", name: "A", condition: installed },
        { id: "b", name: "B" },
      ],
    });
    await p.menu(FILTERS);
    await p.pick(t("filter_duplicate"));
    const names = (p.saved().savedFilters as Doc[]).map((f) => f.name);
    expect(names).toEqual(["A", `A (${t("copy_suffix")})`, "B"]);
    expect(JSON.stringify(p.toasts.at(-1))).toContain(t("toast_filter_saved"));
    await p.menu(FILTERS, 2);
    await p.pick(t("saved_filter_delete"));
    expect((p.saved().savedFilters as Doc[]).map((f) => f.name)).toEqual([
      "A",
      `A (${t("copy_suffix")})`,
    ]);
    await p.close();
  });
});

describe("the filter dialog", () => {
  it("opens titled for a new filter and for a stored one, with the focus on the name", async () => {
    const p = await withFilters({
      savedFilters: [{ id: "a", name: "Kept", condition: installed }],
    });
    await p.click(p.button(t("filter_new"), p.section(FILTERS)));
    expect(p.dialog().textContent).toContain(t("filter_new"));
    expect(document.activeElement).toBe(p.dialog().querySelector("input")?.closest(".sh-input"));
    await p.click(p.button(t("cancel"), p.dialog()));
    await p.menu(FILTERS);
    await p.pick(t("filter_edit"));
    expect(p.dialog().textContent).toContain(t("filter_edit_title", { name: "Kept" }));
    expect((p.dialog().querySelector("input") as HTMLInputElement).value).toBe("Kept");
    await p.close();
  });

  it("refuses a blank name with the note, cuts a long one and saves every field once", async () => {
    const p = await withFilters({ savedFilters: [{ id: "a", name: "Kept" }] });
    await p.click(p.button(t("filter_new"), p.section(FILTERS)));
    await p.type("   ");
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.written).toHaveLength(0);
    expect(p.dialog().textContent).toContain(t("filter_name_required"));
    await p.type("n".repeat(80));
    await p.type("Couch games", 1);
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect(p.written).toHaveLength(1);
    const saved = (p.saved().savedFilters as Doc[]).at(-1);
    expect(saved).toMatchObject({ name: "n".repeat(64), description: "Couch games" });
    expect(p.toasts.some((x) => JSON.stringify(x).includes(t("toast_filter_saved")))).toBe(true);
    await p.close();
  });

  it("saves nothing when cancelled after a change", async () => {
    const p = await withFilters({ savedFilters: [{ id: "a", name: "Kept" }] });
    await p.menu(FILTERS);
    await p.pick(t("filter_edit"));
    await p.type("Changed");
    await p.click(p.button(t("cancel"), p.dialog()));
    expect(p.written).toHaveLength(0);
    await p.close();
  });

  it("lists the library and the collections, and Wishlist and Store only with online on", async () => {
    const kept = { savedFilters: [{ id: "a", name: "Kept" }] };
    const p = await withFilters(kept);
    await p.click(p.button(t("filter_new"), p.section(FILTERS)));
    const off = await p.options(t("filter_preview_source"));
    expect(off.slice(0, 2)).toEqual([t("filter_source_library"), "Faves"]);
    expect(off.some((o) => o?.includes(t("source_wishlist")))).toBe(false);
    await p.close();

    const q = await withFilters({ ...kept, onlineFeaturesEnabled: true });
    await q.click(q.button(t("filter_new"), q.section(FILTERS)));
    const on = await q.options(t("filter_preview_source"));
    expect(on.some((o) => o?.includes(t("source_wishlist")))).toBe(true);
    expect(on.some((o) => o?.includes(t("source_store")))).toBe(true);
    await q.close();
  });

  it("counts and draws the games its condition finds", async () => {
    const p = await withFilters({
      savedFilters: [{ id: "a", name: "Kept", condition: installed }],
    });
    await p.menu(FILTERS);
    await p.pick(t("filter_edit"));
    await p.resolve();
    expect(p.dialog().textContent).toContain(t("preview_count", { count: 3 }));
    expect(p.dialog().querySelectorAll(".ds-card[data-appid]")).toHaveLength(3);
    await p.close();
  });

  it("keeps a collection the library lacks, says so and finds nothing", async () => {
    const source = { type: "collection", collectionId: "gone" };
    const p = await withFilters({
      savedFilters: [{ id: "a", name: "Kept", condition: installed, source }],
    });
    await p.menu(FILTERS);
    await p.pick(t("filter_edit"));
    await p.resolve();
    expect(p.dialog().textContent).toContain(t("filter_collection_not_found"));
    expect(p.dialog().textContent).toContain(t("preview_empty"));
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect((p.saved().savedFilters as Doc[])[0]?.source).toEqual(source);
    await p.close();
  });
});

describe("a saved filter's preview", () => {
  it("shows the summary, the source, the count and the cards, with its three buttons", async () => {
    const p = await withFilters({
      savedFilters: [{ id: "a", name: "Kept", description: "On the couch", condition: installed }],
    });
    await p.menu(FILTERS);
    await p.pick(t("filter_preview"));
    await p.resolve();
    const text = p.dialog().textContent ?? "";
    expect(text).toContain("On the couch");
    expect(text).toContain(t("filter_preview_source_line", { source: t("filter_source_library") }));
    expect(text).toContain(t("preview_count", { count: 3 }));
    expect(p.dialog().querySelectorAll(".ds-card[data-appid]")).toHaveLength(3);
    for (const label of [t("filter_create_shelf"), t("filter_edit"), t("close")])
      expect(p.button(label, p.dialog())).toBeTruthy();
    await p.close();
  });

  it("resolves a smart filter as a smart shelf", async () => {
    const p = await withFilters({
      savedSmartFilters: [{ id: "s", name: "Smart", mode: "custom", condition: installed }],
    });
    await p.menu(SMART);
    await p.pick(t("filter_preview"));
    // The first resolve tells the fields the recipe reads, and the preview asks once more.
    await p.resolve();
    await p.resolve();
    expect(p.dialog().textContent).toContain(t("preview_count", { count: 3 }));
    expect(p.dialog().querySelectorAll(".ds-card[data-appid]")).toHaveLength(3);
    await p.close();
  });

  it("opens the shelf editor on a new shelf from Create shelf, with nothing saved", async () => {
    const p = await withFilters({
      savedFilters: [{ id: "a", name: "Kept", condition: installed }],
    });
    await p.menu(FILTERS);
    await p.pick(t("filter_create_shelf"));
    expect((p.dialog().querySelector("input") as HTMLInputElement).value).toBe("Kept");
    expect(p.written).toHaveLength(0);
    await p.close();
  });
});

describe("the smart editor over a saved smart filter", () => {
  const tabs = () =>
    Array.from(document.querySelectorAll(".ds-dialog-layer [role='tab']")).map((el) =>
      el.textContent?.trim(),
    );
  const stored = {
    id: "s",
    name: "Evenings",
    mode: "quick_play",
    limit: 12,
    visibleHours: [{ start: 19, end: 23 }],
  };

  it("offers only the tabs the smart filter bar saves, and saves the same fields once", async () => {
    const p = await withFilters({ savedSmartFilters: [stored] });
    await p.menu(SMART);
    await p.pick(t("filter_edit"));
    expect(p.dialog().textContent).toContain(t("filter_edit_smart_title", { name: "Evenings" }));
    expect(tabs().length).toBeGreaterThan(1);
    expect(
      tabs().every((tab) =>
        [
          t("edit_tab_source"),
          t("edit_tab_smart_short"),
          t("edit_tab_overrides"),
          t("edit_tab_additional_filters"),
        ].includes(tab ?? ""),
      ),
    ).toBe(true);
    expect(tabs()).not.toContain(t("edit_tab_visual"));
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect(p.written).toHaveLength(1);
    expect((p.saved().savedSmartFilters as Doc[])[0]).toMatchObject(stored);
    await p.close();
  });

  it("opens a new one on the custom recipe, and refuses it without a name", async () => {
    const p = await withFilters({
      savedSmartFilters: [{ id: "s", name: "Kept", mode: "quick_play" }],
    });
    await p.click(p.button(t("filter_new_smart"), p.section(SMART)));
    expect(p.dialog().textContent).toContain(t("filter_new_smart"));
    await p.click(p.button(t("save"), p.dialog()));
    expect(p.written).toHaveLength(0);
    expect(p.dialog().textContent).toContain(t("filter_name_required"));
    await p.type("Later");
    await p.click(p.button(t("save"), p.dialog()));
    await p.flush();
    expect((p.saved().savedSmartFilters as Doc[]).at(-1)).toMatchObject({
      name: "Later",
      mode: "custom",
    });
    await p.close();
  });
});
