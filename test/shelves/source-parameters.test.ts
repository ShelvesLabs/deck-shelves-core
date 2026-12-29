// The parameters a plugin's source declares: the declarations refused whole, and the values a
// source is asked with.
import { describe, expect, it } from "vitest";
import { editorChoices } from "../../src/editor/choices";
import type { Doc } from "../../src/settings/values";
import { refusedSources } from "../../src/shelves/source-parameters";
import { external, shelf, shownWorld } from "../support/shown";

const flag = (name: string): Doc => ({ name, label: name, type: "boolean", default: false });
const number = (more: Doc = {}): Doc => ({
  name: "few",
  label: "Few",
  type: "number",
  min: 0,
  max: 10,
  step: 0.5,
  default: 3,
  ...more,
});
const mood = (more: Doc = {}): Doc => ({
  name: "mood",
  label: "Mood",
  type: "enum",
  values: ["calm", "loud"],
  default: "calm",
  ...more,
});
const words = (more: Doc = {}): Doc => ({
  name: "title",
  label: "Title",
  type: "string",
  maxLength: 5,
  default: "any",
  ...more,
});
const kinds = (more: Doc = {}): Doc => ({
  name: "kinds",
  label: "Kinds",
  type: "set",
  values: ["a", "b", "c"],
  default: ["b", "a"],
  ...more,
});
const EACH = [flag("solo"), number(), mood(), words(), kinds()];
const many = (count: number, text = "v") => Array.from({ length: count }, (_, i) => `${text}${i}`);

function registered(parameters: unknown, kind: "plain" | "context" = "plain") {
  const t = shownWorld();
  t.mount("acme", (api) => {
    const d = { id: "acme.picks", parameters, resolve: () => [2, 1] } as never;
    if (kind === "plain") api.registerShelfSource(d);
    else api.registerContextAwareShelfSource(d);
  });
  return t;
}

describe("a source's declared parameters", () => {
  it.each<[string, unknown]>([
    ["parameter-list", { few: number() }],
    ["parameter-list", null],
    ["parameter-count", many(17).map(flag)],
    ["parameter-invalid", ["few"]],
    ["parameter-name", [flag("")]],
    ["parameter-name", [flag("n".repeat(41))]],
    ["parameter-name", [number({ name: 3 })]],
    ["parameter-name", [flag("__proto__")]],
    ["parameter-repeated", [flag("few"), number()]],
    ["parameter-type", [number({ type: "date" })]],
    ["parameter-type", [number({ type: undefined })]],
    ["parameter-range", [number({ min: 10, max: 10 })]],
    ["parameter-range", [number({ max: undefined })]],
    ["parameter-step", [number({ step: 0 })]],
    ["parameter-values", [mood({ values: [] })]],
    ["parameter-values", [mood({ values: undefined })]],
    ["parameter-values", [mood({ values: ["calm", "calm"] })]],
    ["parameter-values", [kinds({ values: many(33) })]],
    ["parameter-values", [kinds({ values: ["x".repeat(65)] })]],
    ["parameter-length", [words({ maxLength: 0 })]],
    ["parameter-length", [words({ maxLength: 257 })]],
    ["parameter-default", [flag("solo"), { ...flag("other"), default: "yes" }]],
    ["parameter-default", [number({ default: 11 })]],
    ["parameter-default", [mood({ default: "wild" })]],
    ["parameter-default", [words({ default: "longer" })]],
    ["parameter-default", [kinds({ default: ["a", "z"] })]],
    ["parameter-default", [kinds({ default: ["a", "a"] })]],
    ["parameter-default", [kinds({ default: undefined })]],
  ])("refuse it whole, with the reason %s", (reason, parameters) => {
    for (const kind of ["plain", "context"] as const) {
      const { core } = registered(parameters, kind);
      expect(refusedSources(core.registry)).toEqual([{ id: "acme.picks", reason }]);
      expect(core.registry.find("source", "acme.picks")).toBeUndefined();
      expect(editorChoices(core.registry).sources()).toEqual([]);
    }
  });

  it("leave a shelf on a refused source without games", async () => {
    const { core, env } = registered([number({ step: -1 })]);
    const asked = core.shelves.resolveShelf(shelf("s", external("acme.picks")));
    await env.advance(0);
    expect((await asked).ids).toEqual([]);
  });

  it("register at their bounds, and without a label", () => {
    const { label: _, ...bare } = number({ name: "🎮".repeat(40) });
    const bounds = [
      ...many(12).map(flag),
      bare,
      mood({ values: many(32, "🎮"), default: "🎮0" }),
      words({ maxLength: undefined, default: "🎮".repeat(256) }),
      kinds({ default: [] }),
    ];
    for (const parameters of [undefined, [], EACH, bounds]) {
      const { core } = registered(parameters);
      expect(refusedSources(core.registry)).toEqual([]);
      expect(core.registry.list("source").map((d) => d.id)).toContain("acme.picks");
    }
  });

  it("are no matter of the other refusals", () => {
    const t = registered(EACH);
    t.mount("other", (api) => {
      api.registerShelfSource({ id: "acme.picks", resolve: () => [] });
      api.registerShelfSource({ id: "pinned_games", resolve: () => [] });
    });
    t.core.registry.register("source", "other", { id: "" });
    expect(t.core.registry.refusals()).toHaveLength(3);
    expect(refusedSources(t.core.registry)).toEqual([]);
  });

  it("are told of when refused over a source that goes on, until it registers again", () => {
    const t = shownWorld();
    const { api } = t.mount("acme", () => {});
    const register = (parameters: unknown) =>
      api.registerShelfSource({ id: "acme.picks", parameters, resolve: () => [] } as never);
    register(EACH);
    const standing = t.core.registry.find("source", "acme.picks");
    register([number({ step: 0 })]);
    expect(t.core.registry.find("source", "acme.picks")).toBe(standing);
    expect(refusedSources(t.core.registry)).toEqual([
      { id: "acme.picks", reason: "parameter-step" },
    ]);
    register(EACH);
    expect(refusedSources(t.core.registry)).toEqual([]);
  });
});

const DEFAULTS = { solo: false, few: 3, mood: "calm", title: "any", kinds: ["b", "a"] };
const on = (params?: Doc) => ({ ...external("acme.picks"), ...(params ? { params } : {}) });

// A plugin whose sources record what they are asked with: one of each kind, over the same
// parameters, and one of each that declares none.
function asking(shelves: Doc[] = []) {
  const calls: { id: string; args: unknown[] }[] = [];
  const t = shownWorld({ shelves });
  const record =
    (id: string) =>
    (...args: unknown[]) => {
      calls.push({ id, args });
      return [2, 1];
    };
  const { api } = t.mount("acme", (given) => {
    const parameters = EACH as never;
    given.registerShelfSource({ id: "acme.picks", parameters, resolve: record("acme.picks") });
    given.registerContextAwareShelfSource({
      id: "acme.near",
      parameters,
      resolve: record("acme.near"),
    });
    given.registerShelfSource({ id: "acme.bare", resolve: record("acme.bare") });
    given.registerShelfSource({
      id: "acme.empty",
      parameters: [],
      resolve: record("acme.empty"),
    });
    given.registerContextAwareShelfSource({
      id: "acme.nearBare",
      resolve: record("acme.nearBare"),
    });
  });
  const resolve = async (source: Doc) => {
    calls.length = 0;
    const result = t.core.shelves.resolveShelf(shelf("s", source));
    await t.settle();
    await result;
    return calls.map(({ args }) => args);
  };
  return { ...t, api, calls, record, resolve };
}

describe("the values a source is asked with", () => {
  it("are the defaults, and each stored value the parameter takes", async () => {
    const t = asking();
    expect(await t.resolve(on())).toEqual([[200, DEFAULTS]]);
    const stored = { solo: true, few: 0.3, mood: "loud", title: "", kinds: ["c", "a"] };
    expect(await t.resolve(on(stored))).toEqual([[200, stored]]);
    expect(await t.resolve({ ...on(stored), sourceId: "acme.near" })).toEqual([
      [200, stored, { focusedAppid: null, shelfId: "s" }, undefined],
    ]);
  });

  it("are the stored number at either end of its range", async () => {
    const t = asking();
    for (const few of [0, 10])
      expect(await t.resolve(on({ few }))).toEqual([[200, { ...DEFAULTS, few }]]);
  });

  it("leave out what a parameter does not take, and what the source does not declare", async () => {
    const t = asking();
    const stored = {
      solo: "yes",
      few: 10.5,
      mood: "wild",
      title: "longer",
      kinds: ["z", "c", "c"],
      retired: 1,
    };
    expect(await t.resolve(on(stored))).toEqual([[200, { ...DEFAULTS, kinds: ["c"] }]]);
    expect(await t.resolve(on({ kinds: "a", few: null }))).toEqual([[200, DEFAULTS]]);
  });

  it("are a new record each time, out of reach of what is stored and declared", async () => {
    const t = asking();
    const stored = { kinds: ["c"] };
    for (const source of [on(stored), on()]) {
      const [args = []] = await t.resolve(source);
      const values = args[1] as { few: number; kinds: string[] };
      values.few = 9;
      values.kinds.push("d");
    }
    expect(stored).toEqual({ kinds: ["c"] });
    expect(await t.resolve(on())).toEqual([[200, DEFAULTS]]);
  });

  it("are none for a source that declares none, called as before", async () => {
    const t = asking();
    const params = { few: 4 };
    for (const sourceId of ["acme.bare", "acme.empty"])
      expect(await t.resolve({ ...on(params), sourceId })).toEqual([[200]]);
    expect(await t.resolve({ ...on(params), sourceId: "acme.nearBare" })).toEqual([
      [200, undefined, { focusedAppid: null, shelfId: "s" }, undefined],
    ]);
  });

  it("ask a source once per shelf, and again when a value of that shelf changes", async () => {
    const shelves = (few: number) => [shelf("one", on({ few })), shelf("two", on({ few: 9 }))];
    const t = asking(shelves(1));
    const asked = () => t.calls.splice(0).map(({ args }) => (args[1] as Doc).few);
    for (const id of ["one", "two"]) t.show(id);
    await t.settle();
    expect(asked().sort()).toEqual([1, 9]);
    t.change({ shelves: shelves(1) });
    await t.settle();
    expect(asked()).toEqual([]);
    t.change({ shelves: shelves(2) });
    await t.settle();
    expect(asked()).toEqual([2]);
    t.api.refreshShelfSource("acme.picks");
    await t.settle();
    expect(asked().sort()).toEqual([2, 9]);
  });

  it("follow a source registered again with other parameters", async () => {
    const t = asking([shelf("one", on({ few: 9 }))]);
    t.show("one");
    await t.settle();
    t.calls.length = 0;
    const parameters = [number({ max: 5, default: 1 })] as never;
    t.api.registerShelfSource({ id: "acme.picks", parameters, resolve: t.record("again") });
    await t.settle();
    expect(t.calls).toEqual([{ id: "again", args: [200, { few: 1 }] }]);
  });

  it("are read off the shelf by a plugin as they are stored", () => {
    const source = on({ few: 99, retired: 1 });
    const t = asking([shelf("one", source)]);
    expect(t.api.getShelves()[0]?.source).toEqual(source);
  });
});
