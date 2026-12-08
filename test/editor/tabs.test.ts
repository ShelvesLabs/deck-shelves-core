// The library tabs the editor offers: the client's five first, then the place's others.
import { describe, expect, it } from "vitest";
import { DEFAULT_TABS, isUnsupportedTab, offeredTabs } from "../../src/editor/tabs";

describe("the offered tabs", () => {
  it("keeps the client's five first, each as the place lists it, then the place's others", () => {
    const listed = [
      { id: "weekend", name: "Weekend" },
      { id: "/library/installed", name: "Instalados" },
      { id: "fav", name: "Favorites" },
      { id: "collections", name: "Collections" },
    ];
    const offered = offeredTabs(listed).filter((tab) => !isUnsupportedTab(tab));
    expect(offered.map((tab) => tab.id)).toEqual([
      "all",
      "fav",
      "/library/installed",
      "hidden",
      "nonsteam",
      "weekend",
    ]);
  });

  it("offers the five alone when the place lists none", () => {
    expect(offeredTabs([])).toEqual(DEFAULT_TABS);
  });
});
