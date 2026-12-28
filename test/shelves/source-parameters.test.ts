// The parameters a plugin's source declares: the declarations refused whole.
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
    expect(t.core.registry.refusals()).toHaveLength(2);
    expect(refusedSources(t.core.registry)).toEqual([]);
  });
});
