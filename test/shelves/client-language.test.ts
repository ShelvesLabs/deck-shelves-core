// A condition on the client's own language, through an activation: the stored `current` resolves
// as the language the place gives and follows its change.
import type { Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLanguages } from "../support/languages";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const KINDS = { interface: true, subtitles: true, audio: true };
const on = (language: string) => ({ filter: "gameLanguage", options: { language, ...KINDS } });
const CURRENT = on("current");
const not = (condition: Doc) => ({ ...condition, negate: true });
const filterBy = (condition: Doc) => ({ type: "filter", filter: { condition } });
const APPS: LibraryApp[] = [1, 2, 3].map((appId) => ({
  appId,
  name: `Game ${appId}`,
  kind: "game",
}));
const summaries = { 1: ["en", "pt-BR"], 2: ["en", "ja"], 3: ["en"] };
const collections = [{ id: "c1", name: "Picked", appIds: [1, 2] }];
const PICKED = { type: "collection", collectionId: "c1" };

function start(first?: string, shelves: Doc[] = []) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  let language = first;
  const heard = new Set<() => void>();
  const clientLanguage = {
    current: () => language,
    subscribe(listener: () => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
  const library = fakeLibrary(APPS, {
    languages: fakeLanguages(env, { summaries }).port,
    collections,
  });
  const doc = { ...migrate(defaultSettings()), shelves };
  const core = activate({
    host: fakeHost(),
    environment: { ...env, clientLanguage },
    library,
    document: { current: () => doc as never, subscribe: () => () => {} },
  });
  const shown: Record<string, Result | undefined> = {};
  const ids = async (source: Doc) =>
    (await settled(env, core.shelves.resolveShelf({ id: "s", title: "S", limit: 50, source }))).ids;
  return {
    env,
    core,
    doc,
    ids,
    by: (condition: Doc) => ids(filterBy(condition)),
    show: (id: string) =>
      core.live.subscribe(id, (result) => Object.assign(shown, { [id]: result })),
    drawn: (id: string) => shown[id]?.ids,
    speak(next?: string) {
      language = next;
      for (const listener of [...heard]) listener();
    },
  };
}

describe("a condition on the client's language", () => {
  it("resolves as the same condition on the language the place gives, normal and negated", async () => {
    const p = start("pt-BR");
    expect(await p.by(CURRENT)).toEqual(await p.by(on("pt-BR")));
    expect(await p.by(CURRENT)).toEqual([1]);
    expect(await p.by(not(CURRENT))).toEqual([2, 3]);
    const ja = start("ja");
    expect(await ja.by(CURRENT)).toEqual([2]);
    expect(await ja.by(not(CURRENT))).toEqual([1, 3]);
    await p.core.teardown();
    await ja.core.teardown();
  });

  it("is read in a nested group, in a type's own conditions, in a child filter and on a joined result", async () => {
    const p = start("pt-BR");
    const nested = { match: "all", conditions: [{ match: "any", conditions: [CURRENT] }] };
    expect(await p.by(nested)).toEqual([1]);
    expect(await p.ids({ ...PICKED, childFilter: not(CURRENT) })).toEqual([2]);
    const joined = { type: "composite", sources: [PICKED, filterBy({ filter: "installed" })] };
    expect(await p.ids({ ...joined, postFilter: CURRENT })).toEqual([1]);
    expect(await p.ids({ ...joined, childFilter: nested })).toEqual([1]);
    await p.core.teardown();
  });

  it("gives no game, negated or not, while the place gives no language or on a language no list names", async () => {
    const p = start();
    expect(await p.by(CURRENT)).toEqual([]);
    expect(await p.by(not(CURRENT))).toEqual([]);
    const spoken = start("pt-BR");
    expect(await spoken.by(on("pt"))).toEqual([]);
    expect(await spoken.by(not(on("pt")))).toEqual([]);
    await p.core.teardown();
    await spoken.core.teardown();
  });

  it("resolves again a shelf on show when the client's language changes, the document as it was", async () => {
    const shelf = (id: string, condition: Doc) => ({
      id,
      name: id,
      enabled: true,
      limit: 50,
      source: filterBy(condition),
    });
    const shelves = [shelf("mine", CURRENT), shelf("fixed", on("pt-BR"))];
    const p = start("pt-BR", shelves);
    const before = JSON.stringify(p.doc);
    const resolved: string[] = [];
    const { resolve } = p.core.shelves;
    Object.assign(p.core.shelves, {
      resolve(found: { id: string }, o: object) {
        resolved.push(found.id);
        return resolve(found as never, o);
      },
    });
    p.show("mine");
    p.show("fixed");
    await p.env.advance(10);
    expect([p.drawn("mine"), p.drawn("fixed")]).toEqual([[1], [1]]);
    resolved.length = 0;
    p.speak("ja");
    await p.env.advance(10);
    expect([p.drawn("mine"), p.drawn("fixed")]).toEqual([[2], [1]]);
    p.speak(undefined);
    await p.env.advance(10);
    expect([p.drawn("mine"), p.drawn("fixed")]).toEqual([[], [1]]);
    expect(resolved).toEqual(["mine", "mine"]);
    expect(JSON.stringify(p.doc)).toBe(before);
    await p.core.teardown();
  });
});
