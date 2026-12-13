import { describe, expect, it } from "vitest";
import { presentation } from "../src/presentation";
import { startCore } from "../src/start";
import { fakeHost } from "./support/host";
import { kit, started } from "./support/kit";
import { settled } from "./support/settle";

describe("the screens' facade", () => {
  it("offers the document, the commands, the live shelves, the Home and the rules over one activation", async () => {
    const s = await started();
    const facade = presentation(s.start, s.bindings);
    if (!facade) throw new Error("no facade");
    let documents = 0;
    facade.document.subscribe(() => documents++);
    const shelf = facade.shelf("installed");
    let results = 0;
    shelf.subscribe(() => results++);
    await s.env.advance(0);
    expect(shelf.current()?.ids).toEqual([10, 30]);
    expect(facade.home.current().map((r) => r.id)).toEqual(["office", "installed"]);
    await settled(s.env, facade.commands.toggleHidden("installed"));
    await s.env.advance(0);
    expect(documents).toBeGreaterThan(0);
    expect(facade.home.current().map((r) => r.id)).toEqual(["office"]);
    const preview = await settled(
      s.env,
      facade.preview({
        id: "draft",
        limit: 5,
        source: { type: "filter", filter: { condition: { filter: "installed", negate: true } } },
      }),
    );
    expect(preview.ids).toEqual([20]);
    expect(facade.rules.holds({ rules: [{ kind: "charging" }] })).toBe(false);
    expect(facade.rules.known("charging")).toBe(true);
    expect(facade.rules.known("moonPhase")).toBe(false);
    expect(facade.registrations.list("smartSource").length).toBe(34);
    expect(facade.fields().has("device.charging")).toBe(true);
    expect(facade.ports).toBe(s.bindings);
    expect(facade.diagnostics().activationId).toBe("a1");
    expect(results).toBeGreaterThan(0);
    await s.start.teardown();
    expect(s.env.pending).toBe(0);
  });

  it("is none without the user's state", async () => {
    const k = kit();
    const start = startCore({ ...k.bindings, backend: undefined }, { host: fakeHost() });
    expect(presentation(start, k.bindings)).toBeUndefined();
    await start.teardown();
  });
});
