import { describe, expect, it } from "vitest";
import { type Alert, needsOnline, requestOf, signatureText } from "../../src/alerts/requests";
import { alertsOn, type TargetKind, withoutAlertsOn } from "../../src/alerts/targets";

const installed = { filter: "installed" };
const owned = { filter: "owned" };

const DOC = {
  shelves: [
    {
      id: "s1",
      title: "Couch",
      limit: 10,
      manualOrder: [3, 1],
      hiddenAppIds: [7],
      source: { type: "collection", collectionId: "c1", childFilter: installed },
    },
    { id: "s2", title: "Plain", source: { type: "filter", filter: { condition: installed } } },
  ],
  smartShelves: [{ id: "m1", title: "Evening", mode: "quick_play", condition: installed }],
  savedFilters: [{ id: "f1", name: "Deals", source: { type: "store", query: "rpg" } }],
  savedSmartFilters: [{ id: "g1", name: "Late", mode: "quick_play" }],
  alerts: [
    { id: "a1", target: { kind: "shelf", id: "s1" } },
    { id: "a2", target: { kind: "savedFilter", id: "f1" } },
  ],
};

const alert = (kind: TargetKind, id: string, condition?: Record<string, unknown>): Alert => ({
  id: "al",
  target: { kind, id },
  ...(condition ? { condition } : {}),
});

describe("what an alert asks", () => {
  it("asks a shelf's own request up to 500 games, without its manual order", () => {
    const request = requestOf(DOC, alert("shelf", "s1"));
    expect(request).toMatchObject({ id: "s1", stored: "shelf" });
    expect(request?.fields).toMatchObject({ limit: 500, hiddenAppIds: [7] });
    expect(request?.fields.manualOrder).toBeUndefined();
  });

  it("asks a saved filter's query and a saved smart filter as a smart shelf under the alert's id", () => {
    expect(requestOf(DOC, alert("savedFilter", "f1"))?.source).toEqual({
      type: "store",
      query: "rpg",
    });
    const smart = requestOf(DOC, alert("savedSmartFilter", "g1"));
    expect(smart).toMatchObject({
      id: "al",
      stored: "smart",
      source: { type: "smart", mode: "quick_play" },
      fields: { limit: 500 },
    });
  });

  it("joins the alert's condition with what the source already holds", () => {
    const child = requestOf(DOC, alert("shelf", "s1", owned))?.source;
    expect(child).toMatchObject({ childFilter: { match: "all", conditions: [installed, owned] } });
    const filter = requestOf(DOC, alert("shelf", "s2", owned))?.source;
    expect(filter).toMatchObject({
      filter: { condition: { match: "all", conditions: [installed, owned] } },
    });
    const smart = requestOf(DOC, alert("smartShelf", "m1", owned))?.source;
    expect(smart?.condition).toEqual({ match: "all", conditions: [installed, owned] });
  });

  it("takes a shelf target from the list that stores it, when both hold the id", () => {
    const both = {
      shelves: [{ id: "twin", source: { type: "tab", tab: "all" } }],
      smartShelves: [{ id: "twin", mode: "quick_play" }],
    };
    expect(requestOf(both, alert("shelf", "twin"))).toMatchObject({
      stored: "shelf",
      source: { type: "tab", tab: "all" },
    });
    expect(requestOf(both, alert("smartShelf", "twin"))).toMatchObject({
      stored: "smart",
      source: { type: "smart", mode: "quick_play" },
    });
    expect(requestOf({ shelves: both.shelves }, alert("smartShelf", "twin"))).toBeUndefined();
  });

  it("signs a request as the entry its list stores, so a kept signature still holds", () => {
    const smart = requestOf(DOC, alert("smartShelf", "m1", owned));
    const shelf = requestOf(DOC, alert("shelf", "s2"));
    if (!smart || !shelf) throw new Error("no request");
    expect(signatureText(smart, alert("smartShelf", "m1", owned))).toBe(
      '{"condition":{"filter":"owned"},"request":{"condition":{"conditions":[{"filter":"installed"},' +
        '{"filter":"owned"}],"match":"all"},"id":"m1","limit":500,"mode":"quick_play",' +
        '"title":"Evening"},"smart":true}',
    );
    expect(signatureText(shelf, alert("shelf", "s2"))).toBe(
      '{"condition":null,"request":{"id":"s2","limit":500,"source":{"filter":{"condition":' +
        '{"filter":"installed"}},"type":"filter"},"title":"Plain"},"smart":false}',
    );
  });

  it("has no request while its target is gone", () => {
    expect(requestOf(DOC, alert("shelf", "gone"))).toBeUndefined();
  });

  it("takes a value of a plugin's source for no source or filter of its own", () => {
    const params = { type: "store", filter: "discount", list: "wishlist" };
    const source = { type: "external", sourceId: "acme.picks", params };
    const request = requestOf({ shelves: [{ id: "p", source }] }, alert("shelf", "p"));
    if (!request) throw new Error("no request");
    expect(needsOnline(request)).toBe(false);
    const other = { ...request, source: { ...source, params: { ...params, list: "store" } } };
    expect(signatureText(other, alert("shelf", "p"))).not.toBe(
      signatureText(request, alert("shelf", "p")),
    );
  });

  it("says when it reads the Store and changes its signature with its condition", () => {
    const store = requestOf(DOC, alert("savedFilter", "f1"));
    expect(store && needsOnline(store)).toBe(true);
    const plain = requestOf(DOC, alert("shelf", "s2"));
    expect(plain && needsOnline(plain)).toBe(false);
    const a = alert("shelf", "s2");
    const b = alert("shelf", "s2", owned);
    if (!plain) throw new Error("no request");
    expect(signatureText(plain, a)).toBe(signatureText(plain, a));
    expect(signatureText(plain, a)).not.toBe(signatureText(plain, b));
  });

  it("counts the alerts on an entity and drops them with it", () => {
    expect(alertsOn(DOC, "shelf", "s1")).toBe(1);
    expect(withoutAlertsOn(DOC, "shelf", "s1").alerts).toEqual([DOC.alerts[1]]);
    expect(withoutAlertsOn(DOC, "shelf", "s2")).toBe(DOC);
  });
});
