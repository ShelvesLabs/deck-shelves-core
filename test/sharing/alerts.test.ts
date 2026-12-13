import { describe, expect, it } from "vitest";
import { chosenOf, previewOf } from "../../src/backups/files";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { fitShare } from "../../src/sharing/fit";
import {
  type SharePackage,
  shareBundle,
  shareDraft,
  sharePackage,
} from "../../src/sharing/package";

const DOC = {
  savedFilters: [{ id: "f", name: "Deals" }],
  alerts: [{ id: "al_1", name: "Sale", enabled: true, target: { kind: "savedFilter", id: "f" } }],
};

const pack = (state: Doc): SharePackage =>
  sharePackage(
    { deckShelvesSnapshot: 1, state, options: { gameLists: true } },
    {
      schemaVersion: 3,
      pluginVersion: "3.5.0",
      names: { collection: () => undefined, provider: () => undefined },
    },
  );

const here = {
  collections: [],
  holds: () => true,
  online: false,
  random: () => 0.5,
  words: (key: string, values?: Record<string, string>) =>
    values ? `${key}(${Object.values(values).join(",")})` : key,
};

const stateOf = (snapshot: Doc) => snapshot.state as Record<string, Doc[]>;

describe("sharing an alert", () => {
  it("brings its target along, while a target never brings its alerts", () => {
    const draft = shareDraft(DOC, true, [{ kind: "alerts", id: "al_1" }]);
    expect(draft.map((i) => `${i.kind}:${i.id}`)).toEqual(["savedFilters:f", "alerts:al_1"]);
    expect(draft.find((i) => i.kind === "alerts")?.target).toEqual({
      kind: "savedFilters",
      id: "f",
    });
    expect(shareDraft(DOC, true, [{ kind: "savedFilters", id: "f" }]).map((i) => i.id)).toEqual([
      "f",
    ]);
  });

  it("names the target by the sender's id inside the package", () => {
    const share = pack(shareBundle(DOC, [{ kind: "alerts", id: "al_1" }], true).state as Doc);
    expect(share.items.alerts?.[0]).toMatchObject({
      id: "al_1",
      target: { kind: "savedFilter", id: "f" },
    });
    expect(share.items.savedFilters?.[0]?.id).toBe("f");
  });

  it("comes in disabled on the target's new id, and alone is left out and reported", () => {
    const share = pack(shareBundle(DOC, [{ kind: "alerts", id: "al_1" }], true).state as Doc);
    const snapshot = fitShare(share, here);
    const filter = stateOf(snapshot).savedFilters?.[0];
    const alert = stateOf(snapshot).alerts?.[0];
    expect(filter?.id).not.toBe("f");
    expect(alert).toMatchObject({
      enabled: false,
      target: { kind: "savedFilter", id: filter?.id },
    });
    expect(alert?.id).toMatch(/^al_/);
    const alone = fitShare(pack({ alerts: DOC.alerts }), here);
    expect(stateOf(alone).alerts ?? []).toEqual([]);
    expect((alone.report as Record<string, unknown>).file).toEqual(["share_alert_alone(1)"]);
  });

  it("does not import an alert whose target is switched off in the preview", () => {
    const share = pack(shareBundle(DOC, [{ kind: "alerts", id: "al_1" }], true).state as Doc);
    const preview = previewOf(migrate(defaultSettings()), fitShare(share, here));
    if (!preview) throw new Error("no preview");
    const alert = preview.items.find((i) => i.kind === "alerts");
    const filter = preview.items.find((i) => i.kind === "savedFilters");
    expect(alert?.follows).toBe(filter?.key);
    const alone = chosenOf(preview, new Set([String(alert?.key)]));
    expect((alone.state as Record<string, Doc[]>).alerts).toEqual([]);
    const both = chosenOf(preview, new Set([String(alert?.key), String(filter?.key)]));
    expect((both.state as Record<string, Doc[]>).alerts).toHaveLength(1);
  });
});
