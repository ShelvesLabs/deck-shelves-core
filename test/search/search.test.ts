import { describe, expect, it } from "vitest";
import { plain, searchIndex, type Target, typedSearch } from "../../src/search/search";
import { manualEnvironment } from "../support/fakes";

const catalog = (texts: Record<string, string>) => (key: string) => texts[key] ?? key;

const ENGLISH = {
  sync: "Cloud sync",
  sync_desc: "Keeps your shelves the same on every device",
  sync_words: "roaming, mirror",
  backup: "Backup",
  backup_now: "Back up now",
  restore_desc: "Brings back a backup",
  only_english: "Experimental",
  same: "Online",
};
const PORTUGUESE = {
  sync: "Sincronização na nuvem",
  backup: "Cópia de segurança",
  backup_now: "Fazer cópia agora",
  same: "Online",
};

const row = (id: string, fields: Partial<Target> = {}): Target => ({
  id,
  label: id,
  path: [],
  focus: id,
  ...fields,
});

function index(targets: Target[], o: { limit?: number; technical?: boolean } = {}) {
  return searchIndex({
    targets: () => targets,
    texts: () => ({ user: catalog(PORTUGUESE), english: catalog(ENGLISH) }),
    technical: () => o.technical === true,
    limit: o.limit ?? 8,
  });
}

const ids = (hits: { target: Target }[]) => hits.map((h) => h.target.id);

describe("the search", () => {
  it("compares texts without accents, case, and with one space for separators", () => {
    expect(plain("  Sincronização--na_nuvem / A.B ")).toBe("sincronizacao na nuvem a b");
  });

  it("finds a target by its texts in the user's language and in English", () => {
    const found = index([row("sync", { description: "sync_desc", keywords: "sync_words" })]);
    for (const query of ["sincronizacao", "cloud", "mirror", "same on every"])
      expect(ids(found.search(query))).toEqual(["sync"]);
  });

  it("finds nothing for a query of one letter", () => {
    expect(index([row("sync")]).search("s")).toEqual([]);
  });

  it("indexes a text the two languages share once, and an English one alone", () => {
    const found = index([row("same"), row("only_english")]);
    expect(ids(found.search("online"))).toEqual(["same"]);
    expect(ids(found.search("experim"))).toEqual(["only_english"]);
  });

  it("matches internal names only in developer mode", () => {
    const target = row("sync", { aliases: ["cloudSyncEnabled"] });
    expect(index([target]).search("cloudsyncenabled")).toEqual([]);
    expect(ids(index([target], { technical: true }).search("cloudsyncenabled"))).toEqual(["sync"]);
  });

  it("ranks by the best match, then the shorter label, then the declared order", () => {
    const found = index([
      row("in-order", { name: "Bxaxcxkxuxp" }),
      row("described", { name: "Zeta", description: "restore_desc" }),
      row("holding", { name: "Daily backup files" }),
      row("starting", { name: "Backup files" }),
      row("backup"),
      row("short", { name: "Backup it" }),
    ]);
    expect(ids(found.search("backup"))).toEqual([
      "short",
      "starting",
      "backup",
      "holding",
      "described",
      "in-order",
    ]);
  });

  it("keeps each target once and stops at the scope's limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => row(`b${i}`, { name: `Backup ${i}` }));
    expect(index(many, { limit: 12 }).search("backup")).toHaveLength(12);
  });

  it("gives each hit its label and the labels of its path", () => {
    const found = index([row("backup"), row("backup_now", { path: ["backup"] })]);
    expect(found.search("agora")).toEqual([
      expect.objectContaining({ label: "Fazer cópia agora", path: ["Cópia de segurança"] }),
    ]);
  });

  it("builds once, reads the texts again after the language changes and one kind again", () => {
    let reads = 0;
    let shelves = 0;
    const names = ["Indies"];
    const found = searchIndex({
      targets: () => {
        reads++;
        return [row("backup")];
      },
      entities: {
        shelves: () => {
          shelves++;
          return names.map((name) => row(`shelf:${name}`, { name }));
        },
      },
      texts: () => ({ user: catalog(PORTUGUESE), english: catalog(ENGLISH) }),
      limit: 8,
    });
    found.search("indies");
    found.search("backup");
    found.dropTexts();
    found.search("backup");
    names[0] = "Couch";
    expect(ids(found.search("couch"))).toEqual([]);
    found.dropEntities("shelves");
    expect(ids(found.search("couch"))).toEqual(["shelf:Couch"]);
    expect([reads, shelves]).toEqual([1, 2]);
  });
});

describe("a typed search", () => {
  it("searches once the query stops changing, and drops an older query", async () => {
    const env = manualEnvironment();
    const asked: string[] = [];
    const shown: string[] = [];
    const typed = typedSearch(
      env.timers,
      (q) => {
        asked.push(q);
        return [];
      },
      (_, q) => shown.push(q),
    );
    typed.ask("ba");
    await env.advance(100);
    typed.ask("bac");
    await env.advance(100);
    typed.ask("back");
    await env.advance(149);
    expect(asked).toEqual([]);
    await env.advance(1);
    expect([asked, shown]).toEqual([["back"], ["back"]]);
    typed.ask("backu");
    typed.stop();
    await env.advance(200);
    expect(asked).toEqual(["back"]);
  });
});
