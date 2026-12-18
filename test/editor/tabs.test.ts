// The library tabs the editor offers: the client's own first, then the place's others.
import { describe, expect, it } from "vitest";
import { DEFAULT_TABS, isUnsupportedTab, offeredTabs } from "../../src/editor/tabs";

describe("the offered tabs", () => {
  it("keeps the client's own first, each as the place lists it, then the place's others", () => {
    const listed = [
      { id: "weekend", name: "Weekend" },
      { id: "/library/installed", name: "Instalados" },
      { id: "fav", name: "Favorites" },
      { id: "collections", name: "Collections" },
      { id: "Soundtracks", name: "Trilhas sonoras" },
    ];
    const offered = offeredTabs(listed).filter((tab) => !isUnsupportedTab(tab));
    expect(offered.map((tab) => tab.id)).toEqual([
      "all",
      "fav",
      "/library/installed",
      "hidden",
      "nonsteam",
      "ready_to_play",
      "Soundtracks",
      "great_on_machine",
      "great_on_frame",
      "steamos_compatible",
      "controller_friendly",
      "dualshock",
      "dualsense",
      "weekend",
    ]);
  });

  it("offers the client's own alone when the place lists none", () => {
    expect(offeredTabs([])).toEqual(DEFAULT_TABS);
  });
});
