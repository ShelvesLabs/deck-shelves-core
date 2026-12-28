// The names of outside games the store search did not give: the store's basic details, one id to
// a request, a few at a time.
import type { PerGame } from "./records";
import { at, type StoreApi } from "./store-api";

const REQUEST_MS = 4000;
const AT_ONCE = 3;
const A_PASS = 60;

type Named = readonly [number, string];

async function nameOf(api: StoreApi, id: number): Promise<Named[]> {
  const path = `/api/appdetails?appids=${id}&filters=basic&l=english`;
  const fetched = await api.get(path, REQUEST_MS, true);
  const name = "json" in fetched ? at(fetched.json, String(id), "data", "name") : undefined;
  return typeof name === "string" && name ? [[id, name]] : [];
}

async function drain(api: StoreApi, queue: number[], asking: Set<number>, found: Named[]) {
  while (queue.length && !api.paused()) {
    const id = queue.shift() as number;
    found.push(...(await nameOf(api, id)));
    asking.delete(id);
  }
}

interface Asking {
  readonly api: StoreApi;
  readonly names: PerGame<string>;
  readonly now: () => number;
  readonly asking: Set<number>;
}

async function ask(o: Asking, ids: readonly number[]): Promise<Named[]> {
  await o.names.ready();
  const named = (id: number) => o.names.get(id, o.now()) && !o.names.renewing(id);
  const queue = ids.filter((id) => !named(id) && !o.asking.has(id)).slice(0, A_PASS);
  for (const id of queue) o.asking.add(id);
  const found: Named[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, () => drain(o.api, queue, o.asking, found)));
  // What a pause left in the queue is not being asked any more.
  for (const id of queue) o.asking.delete(id);
  if (found.length) await o.names.put(found, o.now());
  return found;
}

/** Asks the names of the ids with none kept, or one to renew, and none asked already; the names
 *  found. */
export function nameAsker(api: StoreApi, names: PerGame<string>, now: () => number) {
  const asking = new Set<number>();
  return (ids: readonly number[]) => ask({ api, names, now, asking }, ids);
}
