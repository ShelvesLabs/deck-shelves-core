import { describe, expect, it } from "vitest";
import { presentation } from "../../src/presentation";
import { LINKS_KEY, linksOf } from "../../src/steam-collections/links";
import { started } from "../support/kit";
import { settled } from "../support/settle";
import { fakeSteamCollections } from "../support/steam-collections";

describe("the screens' Steam collections", () => {
  it("are there only when the edition fills their port and Storage", async () => {
    const s = await started();
    const steamCollections = fakeSteamCollections().port;
    expect(presentation(s.start, s.bindings)?.steamCollections).toBeUndefined();
    const unkept = { ...s.bindings, steamCollections, storage: undefined };
    expect(presentation(s.start, unkept)?.steamCollections).toBeUndefined();
    const bound = presentation(s.start, { ...s.bindings, steamCollections });
    expect(bound?.steamCollections?.report()?.confirmed).toBe(true);
    await s.start.teardown();
  });

  it("keep the link under the account's key, out of the settings, until a reset", async () => {
    const s = await started();
    const fake = fakeSteamCollections();
    const facade = presentation(s.start, { ...s.bindings, steamCollections: fake.port });
    const collections = facade?.steamCollections;
    if (!facade || !collections) throw new Error("no feature");
    const key = facade.accountKey() as string;
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    const games = { games: [10, 30], scope: "all" as const };
    expect(await settled(s.env, collections.create("installed", "Installed", games))).toEqual({
      ok: true,
      left: 0,
    });
    const kept = () => s.bindings.storage.entries.get(LINKS_KEY);
    expect(Object.keys(kept() as object)).toEqual([key]);
    expect(linksOf(kept(), key).installed).toMatchObject({ written: [10, 30], kind: "static" });
    expect(JSON.stringify(facade.document.current())).not.toContain(fake.lists[0]?.id);
    expect(await settled(s.env, facade.resetAll())).toBe(true);
    expect(kept()).toBeUndefined();
    expect(fake.lists).toHaveLength(1);
    await s.start.teardown();
  });
});
