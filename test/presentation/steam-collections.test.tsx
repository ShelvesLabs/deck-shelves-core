// @vitest-environment jsdom
// The Steam collection tab of the shelf editor: where it shows, what each press asks of the port
// and what it says before and after.
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { LibraryApp, LibraryList } from "../../src/ports";
import { openEditor } from "../../src/presentation/editor/editor";
import type { Doc } from "../../src/settings/values";
import { COPY_LIMIT } from "../../src/steam-collections/copy";
import { LINKS_KEY, linksOf } from "../../src/steam-collections/links";
import { text } from "../support/editor";
import { memoryStorage } from "../support/fakes";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import { fakeSteamCollections } from "../support/steam-collections";

const APPS: LibraryApp[] = games(40, (i) => ({
  installed: i < 30,
  deckCompatibility: i < 6 ? "verified" : "playable",
  ...(i === 28 || i === 29 ? { kind: "shortcut" } : {}),
}));
const ids = (from: number, to: number) => APPS.slice(from, to).map((app) => app.appId);

const installed = {
  id: "cozy",
  title: "Cozy",
  enabled: true,
  limit: 12,
  source: { type: "filter", filter: { sort: "alphabetical", condition: { filter: "installed" } } },
};
const verified = {
  ...installed,
  id: "ready",
  title: "Ready",
  source: {
    type: "filter",
    filter: {
      sort: "alphabetical",
      condition: { filter: "deckCompatibility", options: { levels: ["verified"] } },
    },
  },
};
const link = (written: readonly number[], more: Doc = {}) => ({
  id: "c1",
  kind: "static",
  scope: "all",
  written,
  at: 5,
  ...more,
});
const cozy = (appIds: readonly number[]): LibraryList => ({ id: "c1", name: "Cozy", appIds });

interface Opening {
  readonly lists?: LibraryList[];
  readonly dynamic?: boolean;
  readonly links?: Doc;
  readonly fields?: Doc;
  readonly smart?: boolean;
  readonly mode?: "create" | "edit";
  readonly ports?: Doc;
}

async function open(shelf: Doc, o: Opening = {}) {
  const fake = fakeSteamCollections(o.lists ?? [], o.dynamic);
  const library = fakeLibrary([...APPS], { collections: fake.lists });
  const storage = memoryStorage();
  const list = o.smart ? "smartShelves" : "shelves";
  const p = await drawPanel(
    { ...BASE, showcaseSeen: true, advancedModeEnabled: true, [list]: [shelf], ...o.fields },
    { ports: { library, storage, steamCollections: fake.port, ...o.ports } },
  );
  const account = p.screen().facade.accountKey() as string;
  if (o.links) storage.entries.set(LINKS_KEY, { [account]: o.links });
  const settle = async () => {
    for (let i = 0; i < 3; i++)
      await act(async () => {
        await p.env.advance(500);
      });
  };
  await act(async () =>
    openEditor(p.screen(), shelf, {
      kind: o.smart ? "smart" : "shelf",
      mode: o.mode ?? "edit",
      tab: "steamCollection",
    }),
  );
  await settle();
  const editor = p.dialog();
  const tabs = () =>
    Array.from(editor.querySelectorAll('[role="tab"]')).map((tab) => tab.textContent?.trim());
  const press = async (label: string, within: ParentNode = p.dialog()) => {
    await p.click(p.button(label, within));
    await settle();
  };
  const has = (key: string, values?: Doc) => p.dialog().textContent?.includes(text(key, values));
  const links = () => linksOf(storage.entries.get(LINKS_KEY), account);
  const told = async () => {
    await act(async () => library.change());
    await settle();
  };
  const off = (label: string) => {
    const button = p.button(label, p.dialog());
    return button.getAttribute("aria-disabled") === "true" || button.hasAttribute("disabled");
  };
  const buttons = () =>
    Array.from(editor.querySelectorAll('[role="tabpanel"] button')).map((b) => b.textContent);
  const toast = () => p.toasts.at(-1)?.body;
  /** The value of the fact with this name in the last dialog. */
  const fact = (label: string) =>
    Array.from(p.dialog().querySelectorAll(".sh-kv__row"))
      .find((row) => row.querySelector(".sh-kv__key")?.textContent?.startsWith(label))
      ?.querySelector(".sh-kv__value")?.textContent;
  const flip = async (label: string) => {
    const rows = Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="switch"]'));
    const row = rows.find((r) => p.labelOf(r) === label);
    if (!row) throw new Error(`no row "${label}"`);
    await p.click(row);
    await settle();
  };
  return {
    ...p,
    fake,
    library,
    storage,
    editor,
    tabs,
    press,
    has,
    links,
    told,
    settle,
    off,
    buttons,
    toast,
    fact,
    flip,
  };
}

type Opened = Awaited<ReturnType<typeof open>>;

const TAB = text("steam_collection_tab");
const CREATE = text("steam_collection_create");
const CONFIRM = text("steam_collection_create_confirm");
const UPDATE = text("steam_collection_update");
const UNLINK = text("steam_collection_unlink");
const ADVANCED = text("search_switch_level", { level: text("interface_level_advanced") });

describe("the Steam collection tab", () => {
  it("shows for a stored shelf of either kind only with the port", async () => {
    const without = await open(installed, { ports: { steamCollections: undefined } });
    expect(without.tabs()).not.toContain(TAB);
    await without.close();
    const creating = await open(installed, { mode: "create" });
    expect(creating.tabs()).not.toContain(TAB);
    await creating.close();
    const smart = await open({ id: "sm", title: "Picks", mode: "daily_pick" }, { smart: true });
    expect(smart.tabs().at(-1)).toBe(TAB);
    expect(smart.buttons()).toEqual([CREATE]);
    await smart.close();
  });

  it("shows from Advanced up, and below it keeps a linked shelf's line and Unlink", async () => {
    const normal = { advancedModeEnabled: false };
    const none = await open(installed, { fields: normal });
    expect(none.tabs()).not.toContain(TAB);
    await none.close();
    const p = await open(installed, {
      fields: normal,
      lists: [cozy(ids(0, 30))],
      links: { cozy: link(ids(0, 30)) },
    });
    expect(p.tabs()).toContain(TAB);
    expect(p.buttons()).toEqual([ADVANCED, UNLINK]);
    expect(p.editor.textContent).toContain("Cozy");
    await p.press(ADVANCED);
    expect(p.buttons()).toContain(UPDATE);
    expect(p.fake.calls).toEqual([]);
    await p.close();
  });

  it("stays open after an unlink below Advanced, with nothing left to press", async () => {
    const p = await open(installed, {
      fields: { advancedModeEnabled: false },
      lists: [cozy(ids(0, 30))],
      links: { cozy: link(ids(0, 30)) },
    });
    await p.press(UNLINK);
    await p.press(UNLINK);
    expect(p.links()).toEqual({});
    expect(p.tabs()).toContain(TAB);
    expect(p.editor.textContent).toContain(text("steam_collection_unlinked"));
    expect(p.buttons()).toEqual([]);
    expect(p.fake.calls).toEqual([]);
    await p.close();
  });

  it("shows no tab on a client that was not checked, unless the shelf is linked", async () => {
    const lists = () => [cozy(ids(0, 30))];
    const none = await open(installed, { lists: lists(), ports: unconfirmed(lists()) });
    expect(none.tabs()).not.toContain(TAB);
    await none.close();
    const links = { cozy: link(ids(0, 30)) };
    const p = await open(installed, { lists: lists(), links, ports: unconfirmed(lists()) });
    expect(p.tabs()).toContain(TAB);
    expect(p.buttons()).toEqual([UNLINK]);
    expect(p.has("steam_collection_unconfirmed")).toBe(true);
    expect(p.has("steam_collection_unconfirmed_detail")).toBe(true);
    await p.close();
  });

  it("keeps the open tab after an unlink there, with the sentence alone", async () => {
    const lists = [cozy(ids(0, 30))];
    const links = { cozy: link(ids(0, 30)) };
    const p = await open(installed, { lists, links, ports: unconfirmed(lists) });
    await p.press(UNLINK);
    await p.press(UNLINK);
    expect(p.links()).toEqual({});
    expect(p.tabs()).toContain(TAB);
    expect(p.has("steam_collection_unconfirmed")).toBe(true);
    expect(p.buttons()).toEqual([]);
    await p.close();
  });

  it("shows the tab once the client is checked, at the editor's next draw", async () => {
    const p = await open(installed);
    expect(p.tabs()).toContain(TAB);
    await p.close();
    for (const draw of [(q: Opened) => q.told(), (q: Opened) => q.type("Cozier")]) {
      const fake = fakeSteamCollections([]);
      fake.offer({ confirmed: undefined });
      const q = await open(installed, { ports: { steamCollections: fake.port } });
      expect(q.tabs()).not.toContain(TAB);
      fake.offer({ confirmed: true });
      await q.settle();
      expect(q.tabs()).not.toContain(TAB);
      await draw(q);
      expect(q.tabs().at(-1)).toBe(TAB);
      await q.close();
    }
  });

  it("asks Steam nothing while the editor, the tab and a dialog open and close", async () => {
    const p = await open(installed, { dynamic: true });
    await p.press(CREATE);
    await p.press(text("steam_collection_scope_shown"));
    await p.type("Other");
    await p.press(text("cancel"));
    expect(p.fake.calls).toEqual([]);
    expect(p.links()).toEqual({});
    await p.close();
  });
});

function unconfirmed(lists: LibraryList[]) {
  const fake = fakeSteamCollections(lists);
  fake.offer({ confirmed: false });
  return { steamCollections: fake.port, library: fakeLibrary([...APPS], { collections: lists }) };
}

describe("creating a Steam collection from a shelf", () => {
  it("sends every game the shelf finds in one press and links the shelf", async () => {
    const p = await open(installed);
    await p.press(CREATE);
    const said = p.dialog().textContent ?? "";
    expect(said).toContain(`${text("steam_collection_go_in")}30`);
    expect(p.fact(text("steam_collection_non_steam"))).toBe("2");
    expect(said).toContain(text("steam_collection_non_steam_note"));
    expect(said).toContain(text("steam_collection_account_note"));
    await p.press(CONFIRM);
    expect(p.fake.calls).toEqual([["create", "Cozy", ids(0, 30)]]);
    expect(p.links().cozy).toMatchObject({ kind: "static", scope: "all", written: ids(0, 30) });
    expect(p.links().cozy?.id).toBe(p.fake.lists[0]?.id);
    expect(p.toast()).toBe(text("steam_collection_created"));
    expect(p.editor.textContent).toContain(text("steam_collection_state_current"));
    expect(p.buttons()).toEqual([
      UPDATE,
      text("steam_collection_rename"),
      UNLINK,
      text("steam_collection_delete"),
    ]);
    await p.close();
  });

  it("sends only the games shown when asked, and keeps the choice", async () => {
    const p = await open(installed);
    await p.press(CREATE);
    await p.press(text("steam_collection_scope_shown"));
    const said = p.dialog().textContent ?? "";
    expect(said).toContain(`${text("steam_collection_go_in")}12`);
    expect(said).toContain(`${text("steam_collection_out_shown")}18`);
    await p.press(CONFIRM);
    expect(p.fake.calls).toEqual([["create", "Cozy", ids(0, 12)]]);
    expect(p.links().cozy).toMatchObject({ scope: "shown", written: ids(0, 12) });
    await p.close();
  });

  it("never sends a name Steam already has, in any letter case", async () => {
    const p = await open(installed, { lists: [{ id: "x", name: "cozy", appIds: [] }] });
    await p.press(CREATE);
    const field = () => p.dialog().querySelector("input")?.value;
    expect(field()).toBe("Cozy 2");
    expect(p.has("steam_collection_name_numbered", { title: "Cozy" })).toBe(true);
    await p.type("COZY ");
    expect(p.has("steam_collection_name_taken", { name: "COZY" })).toBe(true);
    expect(p.off(CONFIRM)).toBe(true);
    await p.press(CONFIRM);
    await p.type("");
    expect(p.off(CONFIRM)).toBe(true);
    expect(p.fake.calls).toEqual([]);
    await p.close();
  });

  it("links a collection that took only some games and says how many stayed out", async () => {
    const p = await open(installed);
    p.fake.refuse(ids(0, 3));
    await p.press(CREATE);
    await p.press(CONFIRM);
    expect(p.links().cozy?.written).toEqual(ids(3, 30));
    expect(p.toast()).toBe(text("steam_collection_created_left", { n: 3 }));
    await p.close();
  });

  it("says when the shelf's link could not be kept on the device", async () => {
    const p = await open(installed);
    p.storage.write = async () => {
      throw new Error("full");
    };
    await p.press(CREATE);
    await p.press(CONFIRM);
    expect(p.toast()).toBe(text("steam_collection_created_unkept"));
    await p.close();
  });

  it("says that games may come out for being past the limit alone", async () => {
    const many = games(COPY_LIMIT + 20, () => ({ installed: true }));
    const all = many.map((app) => app.appId);
    const lists = [cozy(all)];
    const p = await open(installed, {
      links: { cozy: link(all) },
      ports: {
        library: fakeLibrary(many, { collections: lists }),
        steamCollections: fakeSteamCollections(lists).port,
      },
    });
    await p.press(UPDATE);
    expect(p.has("steam_collection_update_limit")).toBe(true);
    await p.close();
    const few = await open(installed, {
      lists: [cozy(ids(0, 32))],
      links: { cozy: link(ids(0, 32)) },
    });
    await few.press(UPDATE);
    expect(few.has("steam_collection_update_remove")).toBe(true);
    expect(few.has("steam_collection_update_limit")).toBe(false);
    await few.close();
  });

  it("says a refusal in the dialog, links nothing and tries nothing again by itself", async () => {
    const p = await open(installed);
    await p.press(CREATE);
    for (const [reason, key] of [
      ["not-ready", "steam_collection_refused_not_ready"],
      ["unconfirmed-build", "steam_collection_unconfirmed"],
      ["failed", "steam_collection_refused_failed"],
    ] as const) {
      p.fake.next({ ok: false, reason });
      await p.press(CONFIRM);
      expect(p.has(key)).toBe(true);
    }
    expect(p.fake.calls).toHaveLength(3);
    expect(p.links()).toEqual({});
    expect(p.toasts).toEqual([]);
    await p.press(CONFIRM);
    expect(p.links().cozy?.kind).toBe("static");
    await p.close();
  });

  it("asks once however often pressed, and stays open until the answer", async () => {
    let answer: (change: { ok: true; result: "done"; id: string }) => void = () => {};
    const asked: string[] = [];
    const slow = {
      ...fakeSteamCollections().port,
      create: (name: string) => {
        asked.push(name);
        return new Promise((resolve) => {
          answer = resolve;
        });
      },
    };
    const p = await open(installed, { ports: { steamCollections: slow } });
    await p.press(CREATE);
    const dialog = p.dialog();
    await p.press(CONFIRM);
    await p.press(text("cancel"), dialog);
    expect(asked).toEqual(["Cozy"]);
    expect(p.dialog()).toBe(dialog);
    await act(async () => answer({ ok: true, result: "done", id: "c7" }));
    await p.settle();
    expect(p.links().cozy?.id).toBe("c7");
    await p.close();
  });
});

describe("a dynamic collection", () => {
  const DYNAMIC = text("steam_collection_kind_dynamic");

  it("is not spoken of where the place makes none", async () => {
    const p = await open(verified);
    await p.press(CREATE);
    const said = p.dialog().textContent ?? "";
    expect(said).not.toContain(DYNAMIC);
    expect(said).not.toContain(text("steam_collection_static_only_unfiltered").split(":")[0]);
    await p.close();
  });

  it("is not offered for a shelf without a pair, with why in one sentence", async () => {
    const p = await open(installed, { dynamic: true });
    await p.press(CREATE);
    const type = text("filter_type_installed");
    expect(p.has("steam_collection_static_only_filter", { type })).toBe(true);
    expect(p.dialog().querySelectorAll('[role="radio"]')).toHaveLength(2);
    await p.press(CONFIRM);
    expect(p.fake.calls[0]?.[0]).toBe("create");
    await p.close();
  });

  // The first six games pass the filter of the shelf.
  const placed = (manualOrder: number[]) => ({ ...verified, sort: "manual", manualOrder });

  it("is offered for a shelf with games placed by hand that its filters find", async () => {
    const p = await open(placed(ids(2, 4)), { dynamic: true });
    await p.press(CREATE);
    expect(p.has("steam_collection_static_only_added")).toBe(false);
    await p.press(DYNAMIC);
    expect(p.fact(text("steam_collection_scope_all"))).toBe("6");
    await p.press(CONFIRM);
    expect(p.fake.calls[0]?.[0]).toBe("createDynamic");
    await p.close();
  });

  it("is not offered for a shelf with a game added by hand that its filters do not find", async () => {
    const p = await open(placed(ids(9, 10)), { dynamic: true });
    await p.press(CREATE);
    expect(p.has("steam_collection_static_only_added")).toBe(true);
    await p.press(CONFIRM);
    const games = p.fake.calls[0]?.[2];
    expect(p.fake.calls[0]?.[0]).toBe("create");
    expect(games).toEqual(expect.arrayContaining([...ids(0, 6), ...ids(9, 10)]));
    await p.close();
  });

  it("is offered for a shelf with a game added by hand that left the library", async () => {
    const p = await open(placed([999_999]), { dynamic: true });
    await p.press(CREATE);
    expect(p.has("steam_collection_static_only_added")).toBe(false);
    await p.press(DYNAMIC);
    await p.press(CONFIRM);
    expect(p.fake.calls[0]?.[0]).toBe("createDynamic");
    await p.close();
  });

  it("is made of the shelf's filter in one press, then only shown and unlinked", async () => {
    const p = await open(verified, { dynamic: true });
    await p.press(CREATE);
    await p.press(DYNAMIC);
    expect(p.has("steam_collection_dynamic_note")).toBe(true);
    await p.press(CONFIRM);
    const filter = { features: { all: ["deck-verified"] } };
    expect(p.fake.calls).toEqual([["createDynamic", "Ready", filter]]);
    expect(p.links().ready).toMatchObject({ kind: "dynamic", filter });
    expect(p.buttons()).toEqual([UNLINK]);
    expect(p.editor.textContent).toContain(text("steam_collection_dynamic_state"));
    expect(p.editor.textContent).toContain(text("steam_collection_dynamic_in_steam"));
    await p.close();
  });

  it("says when the shelf's filters are no longer the ones it was made with", async () => {
    const made = {
      id: "c1",
      kind: "dynamic",
      filter: { features: { all: ["deck-playable"] } },
      at: 5,
    };
    const p = await open(verified, {
      dynamic: true,
      lists: [{ ...cozy(ids(0, 40)), dynamic: true }],
      links: { ready: made },
    });
    expect(p.editor.textContent).toContain(text("steam_collection_dynamic_drift"));
    expect(p.buttons()).toEqual([UNLINK]);
    await p.close();
  });
});

describe("a linked static collection", () => {
  const linked = (held: readonly number[], written = held) =>
    open(installed, { lists: [cozy(held)], links: { cozy: link(written) } });

  it("says what an update would change and sends it on the press", async () => {
    const p = await linked(ids(0, 25));
    expect(p.editor.textContent).toContain(
      text("steam_collection_state_behind", { add: 5, remove: 0 }),
    );
    await p.press(UPDATE);
    expect(p.dialog().textContent).toContain("5 · Game 26, Game 27, Game 28 +2");
    expect(p.fake.calls).toEqual([]);
    await p.press(text("steam_collection_update_confirm"));
    expect(p.fake.calls).toEqual([["add", "c1", ids(25, 30)]]);
    expect(p.links().cozy?.written).toEqual(ids(0, 30));
    expect(p.toast()).toBe(text("steam_collection_updated"));
    expect(p.editor.textContent).toContain(text("steam_collection_state_current"));
    await p.close();
  });

  it("says the non-Steam games held or put in stay on this device", async () => {
    const whole = await linked(ids(0, 30));
    expect(whole.editor.textContent).toContain(text("steam_collection_non_steam_note"));
    await whole.close();
    const p = await linked(ids(0, 28));
    expect(p.editor.textContent).not.toContain(text("steam_collection_non_steam_note"));
    await p.press(UPDATE);
    expect(p.fact(text("steam_collection_non_steam"))).toBe("2");
    expect(p.has("steam_collection_non_steam_note")).toBe(true);
    await p.close();
  });

  it("takes out what the shelf lost and keeps Steam's additions unless asked", async () => {
    const stale = ids(30, 32);
    const foreign = ids(36, 37);
    const p = await linked([...ids(0, 30), ...stale, ...foreign], [...ids(0, 30), ...stale]);
    expect(p.editor.textContent).toContain(text("steam_collection_state_changed"));
    await p.press(UPDATE);
    const said = p.dialog().textContent ?? "";
    expect(said).toContain(`${text("steam_collection_update_remove")}2 · Game 31, Game 32`);
    expect(said).toContain(`${text("steam_collection_update_foreign")}1 · Game 37`);
    await p.flip(text("steam_collection_update_take_foreign"));
    expect(p.dialog().textContent).not.toContain(text("steam_collection_update_foreign"));
    await p.press(text("steam_collection_update_confirm"));
    expect(p.fake.calls).toEqual([["remove", "c1", [...stale, ...foreign]]]);
    expect(p.links().cozy?.written).toEqual(ids(0, 30));
    await p.close();
  });

  it("has nothing to send when only Steam's additions differ", async () => {
    const p = await linked([...ids(0, 30), ...ids(36, 37)], ids(0, 30));
    await p.press(UPDATE);
    expect(p.has("steam_collection_update_nothing")).toBe(true);
    expect(p.off(text("steam_collection_update_confirm"))).toBe(true);
    await p.close();
  });

  it("renames by the collection's id, never to a name in use", async () => {
    const lists = [cozy(ids(0, 30)), { id: "x", name: "Snug", appIds: [] }];
    const p = await open(installed, { lists, links: { cozy: link(ids(0, 30)) } });
    await p.press(text("steam_collection_rename"));
    const confirm = text("steam_collection_rename_confirm");
    expect(p.off(confirm)).toBe(true);
    await p.type("snug");
    expect(p.has("steam_collection_name_taken", { name: "snug" })).toBe(true);
    expect(p.off(confirm)).toBe(true);
    await p.type("Warm");
    await p.press(confirm);
    expect(p.fake.calls).toEqual([["rename", "c1", "Warm"]]);
    expect(p.toast()).toBe(text("steam_collection_renamed"));
    expect(p.fact(text("title"))).toBe("Warm");
    await p.close();
  });

  it("unlinks after a question, asking Steam nothing", async () => {
    const p = await linked(ids(0, 30));
    await p.press(UNLINK);
    expect(p.has("steam_collection_unlink_title", { name: "Cozy" })).toBe(true);
    await p.press(UNLINK);
    expect(p.fake.calls).toEqual([]);
    expect(p.links()).toEqual({});
    expect(p.fake.lists).toHaveLength(1);
    expect(p.buttons()).toEqual([CREATE]);
    await p.close();
  });

  it("deletes from Steam only after a question that names the collection", async () => {
    const p = await linked([...ids(0, 30), ...ids(36, 38)], ids(0, 30));
    await p.press(text("steam_collection_delete"));
    expect(p.has("steam_collection_delete_title", { name: "Cozy" })).toBe(true);
    expect(p.dialog().textContent).toContain(`${text("steam_collection_delete_foreign")}2`);
    expect(p.fake.calls).toEqual([]);
    await p.press(text("steam_collection_delete_confirm"));
    expect(p.fake.calls).toEqual([["delete", "c1"]]);
    expect(p.links()).toEqual({});
    expect(p.fake.lists).toEqual([]);
    expect(p.toast()).toBe(text("steam_collection_deleted"));
    await p.close();
  });

  it("says a collection is gone from Steam and offers to unlink or create again", async () => {
    const p = await open(installed, { links: { cozy: link(ids(0, 30)) } });
    expect(p.has("steam_collection_missing")).toBe(true);
    expect(p.buttons()).toEqual([text("steam_collection_create_again"), UNLINK]);
    await p.press(text("steam_collection_create_again"));
    await p.press(CONFIRM);
    expect(p.fake.calls).toEqual([["create", "Cozy", ids(0, 30)]]);
    expect(p.links().cozy?.id).toBe(p.fake.lists[0]?.id);
    await p.close();
  });
});
