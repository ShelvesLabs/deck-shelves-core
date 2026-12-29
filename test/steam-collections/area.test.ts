import { describe, expect, it } from "vitest";
import { levelDraws } from "../../src/settings/controls";
import { type AreaFacts, areaState, drawsTab } from "../../src/steam-collections/area";
import type { CollectionLink } from "../../src/steam-collections/links";

const link: CollectionLink = { id: "c1", kind: "static", scope: "all", written: [1], at: 5 };
const cozy = { id: "c1", name: "Cozy", appIds: [1] };

const facts = (more: Partial<AreaFacts> = {}): AreaFacts => ({
  account: "acc",
  links: {},
  shelf: "s1",
  confirmed: true,
  advanced: true,
  loaded: true,
  collections: [cozy],
  ...more,
});

const kind = (more: Partial<AreaFacts>) => areaState(facts(more)).kind;

describe("the Steam collection area", () => {
  it("offers a collection only at Advanced on a client the changes were checked on", () => {
    expect(kind({})).toBe("offer");
    expect(kind({ advanced: false })).toBe("none");
    expect(areaState(facts({ confirmed: false }))).toEqual({ kind: "unconfirmed" });
    expect(kind({ confirmed: false, advanced: false })).toBe("none");
  });

  it("draws its controls from Advanced up", () => {
    const drawn = (doc: Record<string, unknown>) =>
      levelDraws(doc, "editor", "shelf:steamCollection");
    expect(drawn({ advancedModeEnabled: true })).toBe(true);
    expect(drawn({})).toBe(false);
    expect(drawn({ lightModeEnabled: true })).toBe(false);
  });

  it("says the account is unknown in place of its controls, and nothing before the links", () => {
    expect(kind({ account: undefined, links: undefined })).toBe("account");
    expect(kind({ account: undefined, links: undefined, advanced: false })).toBe("none");
    expect(kind({ links: undefined })).toBe("none");
  });

  it("draws a linked collection as Steam has it, by its id", () => {
    const links = { s1: link };
    expect(areaState(facts({ links }))).toEqual({ kind: "static", link, collection: cozy });
    const dynamic = { ...link, kind: "dynamic" as const };
    expect(kind({ links: { s1: dynamic } })).toBe("dynamic");
    expect(kind({ links: { s2: link } })).toBe("offer");
  });

  it("keeps a linked shelf's summary below Advanced, with the name when the library has it", () => {
    const links = { s1: link };
    expect(areaState(facts({ links, advanced: false }))).toEqual({
      kind: "summary",
      link,
      name: "Cozy",
    });
    expect(areaState(facts({ links, advanced: false, collections: [] }))).toEqual({
      kind: "summary",
      link,
      name: undefined,
    });
  });

  it("leaves a linked collection its name and Unlink where the client is not confirmed", () => {
    expect(areaState(facts({ links: { s1: link }, confirmed: false }))).toEqual({
      kind: "unconfirmed",
      link,
      name: "Cozy",
    });
  });

  it("gives the editor no tab for an unlinked shelf where the client is not confirmed", () => {
    const tab = (more: Partial<AreaFacts>) => drawsTab(areaState(facts(more)));
    expect(tab({ confirmed: false })).toBe(false);
    expect(tab({ confirmed: false, links: { s1: link } })).toBe(true);
    expect(tab({})).toBe(true);
    expect(tab({ advanced: false })).toBe(false);
    expect(tab({ advanced: false, links: { s1: link } })).toBe(true);
  });

  it("tells a collection that is gone from one the library has not listed yet", () => {
    const links = { s1: link };
    expect(kind({ links, collections: [] })).toBe("missing");
    expect(kind({ links, collections: [], loaded: false })).toBe("loading");
  });
});
