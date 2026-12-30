// @vitest-environment jsdom
// The rows of a plugin's source in the editor's Source tab: one per parameter, what each changes
// and saves, and the preview that follows.
import type { DeckShelvesPublicAPI, ShelfSourceParameter } from "@deck-shelves/api";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { Doc } from "../../src/settings/values";
import { text } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";

const PARAMETERS: readonly ShelfSourceParameter[] = [
  { name: "solo", label: "Solo only", type: "boolean", default: false },
  {
    name: "few",
    label: "At most",
    type: "number",
    min: 0,
    max: 10,
    step: 1,
    unit: "games",
    default: 3,
  },
  { name: "mood", label: "Mood", type: "enum", values: ["calm", "loud"], default: "calm" },
  { name: "title", label: "Title has", type: "string", maxLength: 4, default: "" },
  { name: "kinds", label: "Kinds", type: "set", values: ["a", "b", "c"], default: ["a"] },
];
const EACH = ["Solo only", "At most", "Mood", "Title has", "Kinds", "a", "b", "c"];

const on = (params?: Doc, sourceId = "acme.picks") => ({
  type: "external",
  sourceId,
  ...(params ? { params } : {}),
});
const collection = { type: "collection", collectionId: "c1" };
const combined = (...sources: Doc[]) => ({ type: "composite", combine: "union", sources });

type Plugin = (api: DeckShelvesPublicAPI, asked: unknown[]) => void;

const picks: Plugin = (api, asked) => {
  const resolve = (_: number, params?: unknown) => {
    asked.push(params);
    return [101, 102];
  };
  api.registerShelfSource({ id: "acme.picks", label: "Picks", parameters: PARAMETERS, resolve });
  api.registerShelfSource({ id: "acme.other", label: "Other", parameters: PARAMETERS, resolve });
  api.registerShelfSource({ id: "acme.bare", label: "Bare", resolve });
};

async function open(source: Doc, plugin?: Plugin) {
  const asked: unknown[] = [];
  const library = fakeLibrary(games(4), {
    collections: [{ id: "c1", name: "Faves", appIds: [101] }],
  });
  const shelf = { id: "s", title: "S", enabled: true, limit: 20, source };
  const p = await drawPanel(
    { ...BASE, advancedModeEnabled: true, shelves: [shelf] },
    { ports: { library } },
  );
  p.start.activation?.runtime.global.register({
    name: "acme",
    apiRange: ">=5.0.0-0 <6.0.0",
    onMount: (api) => plugin?.(api, asked),
  });
  const resolve = async () => {
    await act(async () => {
      await p.env.advance(500);
    });
    await p.flush();
  };
  await p.click(p.button(text("actions")));
  await p.click(p.button(text("edit_shelf")));
  await resolve();
  const labels = () =>
    Array.from(
      p.dialog().querySelectorAll(".sh-row__label, .sh-field__label, .ds-editor-heading"),
    ).map((el) => el.textContent ?? "");
  const rowsOf = (label: string) =>
    Array.from(p.dialog().querySelectorAll<HTMLElement>(".sh-row__label"))
      .filter((el) => el.textContent === label)
      .map((el) => el.closest<HTMLElement>(".sh-row") as HTMLElement);
  /** The last row of a label, the extra source's where both sources have one. */
  const row = (label: string, inside = "") => {
    const found = rowsOf(label).at(-1);
    const target = inside ? (found?.closest(inside) ?? found?.querySelector(inside)) : found;
    if (!target) throw new Error(`no row ${label} in ${labels().join(" | ")}`);
    return target as HTMLElement;
  };
  const choose = async (label: string, option: string) => {
    await p.click(row(label, "[aria-haspopup]"));
    await p.click(p.button(option, p.dialog()));
  };
  const step = async (label: string) => {
    await act(async () => {
      row(label, '[role="slider"]').dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    await p.flush();
  };
  const isOn = (label: string, role: string) =>
    row(label, `[role="${role}"]`).getAttribute("aria-checked") === "true";
  const save = async () => {
    await p.click(p.button(text("save"), p.dialog()));
    const stored = p.screen().facade.document.current()?.shelves?.[0] as Doc | undefined;
    return JSON.parse(JSON.stringify(stored?.source)) as Doc;
  };
  return { ...p, asked, resolve, labels, row, choose, step, isOn, save };
}

const parameterRows = (labels: string[]) => labels.filter((label) => EACH.includes(label));

describe("the rows of a plugin's source", () => {
  it("are one per parameter under the source's picker, in the declared order", async () => {
    const p = await open(on({ few: 99, mood: "loud", retired: 1 }), picks);
    expect(parameterRows(p.labels())).toEqual(EACH);
    expect(p.labels().indexOf("Solo only")).toBe(p.labels().indexOf(text("source_external")) + 1);
    expect(p.row("At most").textContent).toContain("3 games");
    expect(p.row("Mood").textContent).toContain("loud");
    expect([
      p.isOn("Solo only", "switch"),
      p.isOn("a", "checkbox"),
      p.isOn("b", "checkbox"),
    ]).toEqual([false, true, false]);
    // Saved untouched, what is stored out of range stays.
    expect(await p.save()).toEqual(on({ few: 99, mood: "loud", retired: 1 }));
    await p.close();
  });

  it("change the draft and its preview, and save what differs from the defaults", async () => {
    const p = await open(on(), picks);
    const last = async () => {
      await p.resolve();
      return p.asked.at(-1);
    };
    await p.click(p.row("Solo only", '[role="switch"]'));
    expect(await last()).toMatchObject({ solo: true, few: 3 });
    await p.step("At most");
    expect(await last()).toMatchObject({ solo: true, few: 4 });
    await p.choose("Mood", "loud");
    expect(await last()).toMatchObject({ mood: "loud" });
    await p.type("longer", 1);
    expect(await last()).toMatchObject({ title: "long" });
    await p.click(p.row("c", '[role="checkbox"]'));
    await p.click(p.row("a", '[role="checkbox"]'));
    expect(await last()).toEqual({ solo: true, few: 4, mood: "loud", title: "long", kinds: ["c"] });
    await p.click(p.row("Solo only", '[role="switch"]'));
    expect(await p.save()).toEqual(on({ few: 4, mood: "loud", title: "long", kinds: ["c"] }));
    await p.close();
  });

  it("are in each source's own block of a combined shelf, before its order", async () => {
    const p = await open(
      combined(on({ few: 1 }), { ...on({ few: 7 }, "acme.other"), limit: 5 }),
      picks,
    );
    const labels = p.labels();
    expect(parameterRows(labels)).toEqual([...EACH, ...EACH]);
    const sort = text("composite_source_sort");
    expect(labels.indexOf("Kinds")).toBeLessThan(labels.indexOf(sort));
    expect(labels.lastIndexOf("Kinds")).toBeLessThan(labels.lastIndexOf(sort));
    expect(p.row("At most").textContent).toContain("7 games");
    await p.step("At most");
    expect(await p.save()).toEqual(
      combined(on({ few: 1 }), { ...on({ few: 8 }, "acme.other"), limit: 5 }),
    );
    await p.close();
  });

  it("start over on another source", async () => {
    const p = await open(on({ few: 9 }), picks);
    await p.choose(text("source_external"), "Other");
    expect(p.row("At most").textContent).toContain("3 games");
    expect(await p.save()).toEqual(on(undefined, "acme.other"));
    await p.close();
  });

  it("take the plugin's texts for a parameter and for a value", async () => {
    const p = await open(on(), (api, asked) => {
      picks(api, asked);
      api.registerTranslations("en-US", {
        "integration_acme.picks.few": "No more than",
        "integration_acme.picks.kinds.b": "Kind B",
        "integration_acme.picks.mood.calm": "Quiet",
      });
    });
    const labels = p.labels();
    expect(labels).toEqual(expect.arrayContaining(["No more than", "Kind B", "Mood"]));
    expect(labels).not.toContain("At most");
    expect(p.row("Mood").textContent).toContain("Quiet");
    await p.close();
  });

  it("are gone while the plugin is away, every value kept", async () => {
    const stored = combined(collection, on({ few: 99, solo: false, retired: 1 }));
    const p = await open(stored);
    expect(parameterRows(p.labels())).toEqual([]);
    await p.type("Renamed");
    expect(await p.save()).toEqual(stored);
    await p.close();
  });

  it("are none for a source that declares none, and none of another type", async () => {
    for (const source of [on(undefined, "acme.bare"), collection]) {
      const p = await open(source, picks);
      expect(parameterRows(p.labels())).toEqual([]);
      expect(await p.save()).toEqual(source);
      await p.close();
    }
  });
});
