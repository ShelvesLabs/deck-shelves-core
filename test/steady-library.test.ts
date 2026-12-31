import { describe, expect, it } from "vitest";
import type { LibraryApp, LibraryList } from "../src/ports";
import { listingMoved, steadyLibrary } from "../src/steady-library";
import { fakeLibrary } from "./support/library";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", installed: true },
  { appId: 2, name: "Birch Hollow" },
  { appId: 3, name: "Copper Tide" },
];

function heard(collections: LibraryList[] = []) {
  const place = fakeLibrary([...APPS], { collections });
  const library = steadyLibrary(place);
  if (!library) throw new Error("no library");
  const told: { apps?: readonly number[]; listed?: readonly number[] }[] = [];
  const stop = library.subscribe((change) => told.push(change));
  return { place, library, told, stop };
}

describe("the steady library", () => {
  it("drops a notice for the whole library when nothing it lists moved", () => {
    const h = heard();
    h.place.change();
    h.place.replace(APPS.map((a) => ({ ...a })));
    expect(h.told).toEqual([]);
  });

  it("names the apps that changed, and tells all when apps come or go", () => {
    const h = heard();
    h.place.replace(APPS.map((a) => (a.appId === 2 ? { ...a, installed: true } : a)));
    h.place.replace([...APPS, { appId: 4, name: "Dawn Relay" }]);
    h.place.replace(APPS.slice(1));
    h.place.replace(APPS.map((a) => ({ ...a, favorite: true })));
    expect(h.told).toEqual([{ apps: [2] }, {}, {}, {}]);
  });

  it("tells all when a collection moved, and passes on a notice that names its apps", () => {
    const collections: LibraryList[] = [{ id: "c1", name: "Weekend", appIds: [1] }];
    const h = heard(collections);
    collections[0] = { id: "c1", name: "Weekend", appIds: [1, 2] };
    h.place.change();
    h.place.change([3]);
    h.place.change([]);
    expect(h.told).toEqual([{}, { apps: [3], listed: [] }, { apps: [], listed: [] }]);
  });

  it("reads again only the apps a notice names, while the library lists the same apps", () => {
    const read: number[] = [];
    const counted = (app: LibraryApp) => ({
      ...app,
      toJSON() {
        read.push(app.appId);
        return app;
      },
    });
    const apps = APPS.map(counted);
    const place = fakeLibrary(apps);
    const library = steadyLibrary(place);
    const told: { apps?: readonly number[]; listed?: readonly number[] }[] = [];
    library?.subscribe((change) => told.push(change));
    read.length = 0;
    apps[2] = counted({ ...APPS[2], installed: true });
    place.change([3]);
    expect(read).toEqual([3]);
    place.change();
    place.change([5]);
    expect(told).toEqual([
      { apps: [3], listed: [3] },
      { apps: [5], listed: [5] },
    ]);
    expect(read).toEqual([3, 1, 2, 3, 1, 2, 3]);
  });

  it("says which named apps' listing moved, all of them when the lists moved", () => {
    const collections: LibraryList[] = [{ id: "c1", name: "Weekend", appIds: [1] }];
    const h = heard(collections);
    const apps = h.place.apps() as LibraryApp[];
    h.place.change([1, 2]);
    apps[1] = { ...APPS[1], installed: true };
    h.place.change([1, 2]);
    collections[0] = { id: "c1", name: "Weekend", appIds: [1, 3] };
    h.place.change([1]);
    expect(h.told.map((c) => c.listed)).toEqual([[], [2], [1]]);
    expect(h.told.map(listingMoved)).toEqual([false, true, true]);
    expect(listingMoved({})).toBe(true);
    expect(listingMoved({ apps: [4] })).toBe(true);
  });

  it("keeps every other member of the place, and stops hearing it with its last listener", () => {
    const h = heard();
    expect(h.library.apps()).toBe(h.place.apps());
    expect(h.library.loaded).toBe(true);
    h.stop();
    h.place.replace(APPS.slice(1));
    expect(h.told).toEqual([]);
    expect(steadyLibrary(undefined)).toBeUndefined();
  });
});
