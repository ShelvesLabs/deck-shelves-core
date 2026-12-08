// @vitest-environment jsdom
// The Decoration tab of the shelf editor and the user's own images, drawn from the panel over the
// kit's fakes, against the 3.4.2 Decoration tab.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import { localImages } from "../../src/presentation/images";
import { fakeLibrary } from "../support/library";
import { scriptedBackend } from "../support/fakes";
import { games } from "../support/rows";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import type { Doc, Stored } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) =>
    String(values[k] ?? ""),
  );

const installed = {
  type: "filter",
  filter: { condition: { match: "all", conditions: [{ filter: "installed" }] } },
};
const shelf = (fields: Doc = {}) => ({
  id: "a",
  title: "A",
  enabled: true,
  limit: 20,
  source: installed,
  ...fields,
});
const PNG = "data:image/png;base64,iVBORw==";

let drawn: (() => Promise<void>) | undefined;
afterEach(async () => {
  await drawn?.();
  drawn = undefined;
});

const COLLECTIONS = [{ id: "c1", name: "Faves", appIds: [103, 101, 102] }];

async function decorations(fields: Doc = {}, options: PanelOptions = {}) {
  const library = fakeLibrary(
    games(6, (i) => ({ installed: i < 4 })),
    { collections: COLLECTIONS, tabs: [] },
  );
  const p = await drawPanel(
    { ...BASE, shelves: [shelf(fields)] },
    {
      ...options,
      ports: { library, ...options.ports },
      methods: {
        pictures_folder: () => "/home/user/Pictures",
        read_image: ({ path }) =>
          String(path).startsWith("/home/user/") ? { ok: true, dataUrl: PNG } : { ok: false },
        ...options.methods,
      },
    },
  );
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await p.close();
  };
  drawn = close;
  await p.click(p.button(t("actions")));
  await p.click(p.button(t("edit_shelf")));
  await act(async () => {
    await p.env.advance(500);
  });
  await p.flush();
  const tab = Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]')).find(
    (el) => el.textContent?.trim() === t("edit_tab_decoration"),
  );
  await p.click(tab as HTMLElement);
  const add = () => p.dialog().querySelector<HTMLElement>(".ds-deco-add") as HTMLElement;
  const cards = () => Array.from(p.dialog().querySelectorAll<HTMLElement>(".ds-deco-card"));
  const open = () => p.dialog().querySelector<HTMLElement>(".ds-deco-card--open");
  const choose = async (row: string, option: string) => {
    const label = Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label")).find(
      (el) => el.textContent === row,
    );
    await p.click(label?.closest<HTMLElement>("[aria-haspopup]") as HTMLElement);
    await p.click(p.button(option, p.dialog()));
  };
  const save = async () => {
    await p.click(p.button(t("save"), p.dialog()));
    return p.saved().shelves?.[0] as Stored;
  };
  return { ...p, close, add, cards, open, choose, save };
}

describe("the decoration cards", () => {
  it("add a card at the focused place, open, and sort the shelf by hand on the first one", async () => {
    const p = await decorations({
      source: { type: "collection", collectionId: "c1" },
      sort: "playtime",
    });
    expect(p.dialog().textContent).toContain(t("decoration_intro"));
    const preview = p.dialog().querySelectorAll<HTMLElement>(".ds-editor-preview .ds-card");
    await act(async () => {
      (preview[2] as HTMLElement).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    await p.click(p.add());
    expect(p.open()?.textContent).toContain(`${t("decoration_card_label")} #1`);
    await p.choose(t("decoration_mode"), t("decoration_mode_text"));
    await p.type("Hi there", 1);
    const saved = await p.save();
    expect(saved.syntheticCards).toEqual([
      expect.objectContaining({ position: 2, size: "normal", text: "Hi there" }),
    ]);
    expect(saved.sort).toBe("manual");
    expect(saved.manualBaseSort).toBe("playtime");
    expect(saved.manualOrder).toEqual(expect.arrayContaining([101, 102, 103]));
    await p.close();
  });

  it("sort a lone filter source by hand when the first card comes, on its own sort", async () => {
    const p = await decorations();
    await p.click(p.add());
    const saved = await p.save();
    expect(saved.syntheticCards).toHaveLength(1);
    expect(saved.sort).toBeUndefined();
    expect(saved.source?.filter?.sort).toBe("manual");
    expect(saved.manualOrder).toEqual([101, 102, 103, 104]);
    await p.close();
  });

  it("leave a shelf sorted by hand as it is", async () => {
    const p = await decorations({ sort: "manual", manualOrder: [104, 101] });
    await p.click(p.add());
    const saved = await p.save();
    expect(saved.manualOrder).toEqual([104, 101]);
    expect(saved.syntheticCards).toHaveLength(1);
    await p.close();
  });

  it("show each mode's rows, the link only with content and the shadow only with a link", async () => {
    const p = await decorations({ syntheticCards: [{ position: 0, size: "normal", text: "Hi" }] });
    expect(p.cards()[0]?.textContent).toContain("“Hi”");
    await p.click(p.cards()[0] as HTMLElement);
    const box = () => p.open()?.textContent ?? "";
    expect(box()).toContain(t("decoration_link_url"));
    expect(box()).not.toContain(t("decoration_shadow_mode"));
    expect(box()).toContain(t("decoration_hero_enable"));
    await p.type("example.com/page", 2);
    expect(box()).toContain(t("decoration_shadow_mode"));
    await p.choose(t("decoration_shadow_mode"), t("decoration_shadow_always"));
    await p.choose(t("decoration_shadow_mode"), t("decoration_shadow_never"));
    await p.choose(t("decoration_size"), t("decoration_size_featured"));
    await p.choose(t("decoration_mode"), t("decoration_mode_none"));
    expect(box()).not.toContain(t("decoration_link_url"));
    await p.click(p.button(t("decoration_card_done"), p.dialog()));
    expect(p.open()).toBeNull();
    const saved = await p.save();
    expect((saved.syntheticCards as Doc[])[0]).toMatchObject({ position: 0, size: "featured" });
    expect((saved.syntheticCards as Doc[])[0].shadowMode).toBeUndefined();
    expect((saved.syntheticCards as Doc[])[0].link).toBeUndefined();
    await p.close();
  });

  it("remove a card, and a closed card shows its marks", async () => {
    const p = await decorations({
      syntheticCards: [
        {
          position: 0,
          size: "featured",
          text: "A",
          placeholder: true,
          link: { type: "url", value: "https://x.io" },
        },
        { position: 1, size: "normal", text: "B" },
      ],
    });
    const first = p.cards()[0]?.textContent ?? "";
    expect(first).toContain(t("decoration_size_featured"));
    expect(first).toContain("🔗");
    expect(first).toContain("▢");
    await p.click(p.cards()[1] as HTMLElement);
    await p.click(p.button(t("remove"), p.open() as HTMLElement));
    const saved = await p.save();
    expect((saved.syntheticCards as Doc[]).map((c: Doc) => c.text)).toEqual(["A"]);
    await p.close();
  });

  it("browse for an image from the pictures folder, and show it through the backend", async () => {
    const p = await decorations(
      { syntheticCards: [{ position: 0, size: "normal" }] },
      { picks: ["/home/user/Pictures/card.png"] },
    );
    await p.click(p.cards()[0] as HTMLElement);
    await p.choose(t("decoration_mode"), t("decoration_mode_image"));
    await p.click(p.button(t("decoration_image_browse"), p.dialog()));
    await p.flush();
    expect(p.pickedFrom.at(-1)).toEqual({
      file: {
        start: "/home/user/Pictures",
        extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"],
      },
    });
    await p.flush();
    const img = p.open()?.querySelector<HTMLImageElement>("img");
    expect(img?.getAttribute("src")).toBe(PNG);
    expect(((await p.save()).syntheticCards as Doc[])[0].image).toBe(
      "/home/user/Pictures/card.png",
    );
    await p.close();
  });

  it("have no browse button where the place has no file picker", async () => {
    const p = await decorations({ syntheticCards: [{ position: 0, size: "normal" }] });
    await p.click(p.cards()[0] as HTMLElement);
    await p.choose(t("decoration_mode"), t("decoration_mode_image"));
    expect(p.open()?.textContent).toContain(t("decoration_image_pick_hint"));
    expect(() => p.button(t("decoration_image_browse"), p.dialog())).toThrow();
    await p.close();
  });
});

describe("the user's own images", () => {
  it("read a home path once, keep the last 24, and pass an address as it is", async () => {
    const backend = scriptedBackend({
      read_image: ({ path }) => ({ ok: true, dataUrl: `data:,${String(path)}` }),
      pictures_folder: () => "",
    });
    const images = localImages(backend);
    const heard: number[] = [];
    images.subscribe(() => heard.push(heard.length));
    expect(images.address("https://x.io/a.png")).toBe("https://x.io/a.png");
    expect(images.address(PNG)).toBe(PNG);
    expect(images.address("/home/a.png")).toBeUndefined();
    expect(images.address("/home/a.png")).toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    expect(images.address("/home/a.png")).toBe("data:,/home/a.png");
    expect(backend.calls.filter((c) => c.method === "read_image")).toHaveLength(1);
    expect(heard).toHaveLength(1);
    for (let i = 0; i < 24; i++) images.address(`/home/${i}.png`);
    await new Promise((r) => setTimeout(r, 0));
    images.address("/home/a.png");
    expect(backend.calls.filter((c) => c.method === "read_image")).toHaveLength(26);
    expect(await images.folder()).toBe("~/Pictures");
    expect(await localImages(undefined).folder()).toBe("~/Pictures");
  });
});
