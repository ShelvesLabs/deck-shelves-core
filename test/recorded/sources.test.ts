// The reference's source cases through the core: what each asks the Engine and what comes back,
// resolved from its entry, and shown from a document that stores it up to its first result.
import type { Request, Result } from "@santojon/resolver";
import { describe, expect, it, vi } from "vitest";
import { defaultSettings, migrate } from "../../src/settings/model";
import { readingsOf, type SourceCase, sourceCases, startWorld, storedCase } from "../support/cases";
import { recordedFile, recordedText } from "../support/recorded";
import { settled } from "../support/settle";

// Every request the Engine gets.
const asked = vi.hoisted(() => [] as unknown[]);

vi.mock("@santojon/resolver", async (original) => {
  const engine = await original<typeof import("@santojon/resolver")>();
  const resolve: typeof engine.resolve = (request, ...rest) => {
    asked.push(request);
    return engine.resolve(request, ...rest);
  };
  const resolveGradually: typeof engine.resolveGradually = (request, ...rest) => {
    asked.push(request);
    return engine.resolveGradually(request, ...rest);
  };
  return { ...engine, resolve, resolveGradually };
});

// The request without what every request carries alike: the clock, the definitions, the families.
const requestOf = (r: Request) => ({
  source: r.source,
  limit: r.limit,
  sort: r.sort,
  manualOrder: r.manualOrder,
  manualBase: r.manualBase,
  hidden: r.hidden,
  dedupeByName: r.dedupeByName,
  viewId: r.viewId,
  seed: r.seed,
  orders: r.orders,
});

const recordOf = (c: SourceCase, result: Result) => ({
  id: c.id,
  requests: (asked as Request[]).map(requestOf),
  state: result.state,
  ids: result.ids,
});

async function resolved(c: SourceCase) {
  const { env, core } = startWorld(readingsOf(c));
  const { list, entry } = storedCase(c);
  asked.length = 0;
  const result = await settled(
    env,
    list === "smartShelves"
      ? core.shelves.resolveSmartShelf(entry)
      : core.shelves.resolveShelf(entry),
  );
  const record = recordOf(c, result);
  await core.teardown();
  return record;
}

async function shown(c: SourceCase) {
  const { list, entry } = storedCase(c);
  const doc = { ...migrate(defaultSettings()), [list]: [entry] };
  const document = { current: () => doc as never, subscribe: () => () => {} };
  const { env, core } = startWorld(readingsOf(c), document);
  asked.length = 0;
  const first = new Promise<Result>((done) => core.live.subscribe(String(entry.id), done));
  const record = recordOf(c, await settled(env, first));
  await core.teardown();
  return record;
}

async function each<T>(record: (c: SourceCase) => Promise<T>): Promise<T[]> {
  const records: T[] = [];
  for (const c of sourceCases()) records.push(await record(c));
  return records;
}

describe("the reference's source cases, as recorded", () => {
  it("asks the Engine the same and gets the same from each entry", async () => {
    await expect(recordedText(await each(resolved))).toMatchFileSnapshot(recordedFile("sources"));
  });

  it("asks and gets the same for each entry shown from its document", async () => {
    await expect(recordedText(await each(shown))).toMatchFileSnapshot(recordedFile("shown"));
  });
});
