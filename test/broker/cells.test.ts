// The cells the broker keeps: a list of entities reads again only the cells that changed, and never
// shows an answer that no longer stands.
import type { FieldDescriptor } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { createBroker } from "../../src/broker/broker";
import { type Answer, createCells } from "../../src/broker/cells";
import { createRegistry } from "../../src/registry/registry";
import { manualEnvironment } from "../support/fakes";
import { settled } from "../support/settle";

const known = (value: number, more: Partial<Answer> = {}): Answer => ({
  state: "known",
  value,
  at: 0,
  stale: false,
  ...more,
});
const ids = (count: number) => Array.from({ length: count }, (_, i) => String(i));

function filled(count: number, more?: Partial<Answer>) {
  let now = 0;
  const cells = createCells(() => now);
  const column = cells.column("a", "", "a.x");
  for (const id of ids(count)) cells.put(column, id, known(Number(id), more));
  const list = cells.listOf(ids(count));
  return {
    cells,
    column,
    list,
    pass(ms: number) {
      now += ms;
    },
  };
}

describe("a column's rows", () => {
  it("read the same map while nothing changed, for equal lists too", () => {
    const { cells, column, list } = filled(5);
    const first = cells.row(column, list).cells;
    expect(cells.row(column, cells.listOf(ids(5))).cells).toBe(first);
    cells.put(column, "2", known(2));
    expect(cells.row(column, list).cells).toBe(first);
  });

  it("read one changed cell again, and leave the map handed out before as it was", () => {
    const { cells, column, list } = filled(5);
    const first = cells.row(column, list).cells;
    cells.put(column, "2", known(20));
    const second = cells.row(column, list).cells;
    expect([...second.keys()]).toEqual(ids(5));
    expect(second.get("2")?.value).toBe(20);
    expect(second.get("3")).toBe(first.get("3"));
    expect(first.get("2")?.value).toBe(2);
  });

  it("want a stale, a failed and an unanswered cell, until each is answered", () => {
    const { cells, column } = filled(3);
    const list = cells.listOf(["0", "1", "2", "9"]);
    cells.outdate(column, "0");
    cells.put(column, "1", { state: "error", at: 0, stale: true });
    expect([...cells.row(column, list).wanting].sort()).toEqual(["0", "1", "9"]);
    for (const id of ["0", "1", "9"]) cells.put(column, id, known(7));
    const row = cells.row(column, list);
    expect(row.wanting.size).toBe(0);
    expect(row.cells.get("9")?.value).toBe(7);
  });

  it("want a cell again once it is past its age", () => {
    const { cells, column, list, pass } = filled(3, { expires: 100 });
    cells.put(column, "1", known(1, { expires: 200 }));
    expect(cells.row(column, list).wanting.size).toBe(0);
    pass(100);
    expect([...cells.row(column, list).wanting]).toEqual(["0", "2"]);
    pass(100);
    expect(cells.row(column, list).wanting.size).toBe(3);
  });

  it("stay right after more changes than are kept", () => {
    const { cells, column, list } = filled(3);
    cells.row(column, list);
    for (let turn = 0; turn < 9_000; turn += 1) cells.put(column, "1", known(turn));
    cells.put(column, "2", known(-1));
    const row = cells.row(column, list).cells;
    expect([...row.values()].map((cell) => cell.value)).toEqual([0, 8_999, -1]);
  });
});

// Values a test moves, read under two accounts, one field with an age.
function world() {
  const values = new Map<string, number>();
  let account = "a";
  const heard = new Set<() => void>();
  const field = (id: string, more: Partial<FieldDescriptor> = {}) =>
    ({
      id,
      scope: "game",
      type: "number",
      displayName: id,
      uses: ["sort"],
      dependsOnAccount: false,
      ...more,
    }) as FieldDescriptor;
  const valueFor = (id: string, entity: string) =>
    values.get(`${id === "w.mine" ? account : ""}${id}${entity}`) ?? Number(entity);
  return {
    fields: ["w.x", "w.old", "w.mine"],
    provider: {
      id: "w",
      displayName: "w",
      fields: [
        field("w.x"),
        field("w.old", { maxAge: 60 }),
        field("w.mine", { dependsOnAccount: true }),
      ],
      resolve: async (q: { entities: readonly string[]; fields: readonly string[] }) => ({
        cells: Object.fromEntries(
          q.entities.map((e) => [
            e,
            Object.fromEntries(
              q.fields.map((f) => [f, { known: true as const, value: valueFor(f, e) }]),
            ),
          ]),
        ),
        complete: true,
      }),
    },
    account: {
      current: () => account,
      subscribe(listener: () => void) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
    set: (id: string, entity: string, value: number) =>
      values.set(`${id === "w.mine" ? account : ""}${id}${entity}`, value),
    switchTo(next: string) {
      account = next;
      for (const listener of [...heard]) listener();
    },
  };
}

function brokerOver(w: ReturnType<typeof world>, env = manualEnvironment(1_000_000)) {
  const registry = createRegistry({});
  registry.register("dataProvider", "owner", w.provider);
  return { env, broker: createBroker({ registry, environment: env, account: w.account }) };
}

type Over = ReturnType<typeof brokerOver>;

async function read({ env, broker }: Over, fields: string[], entities: string[]) {
  const { cells } = await settled(env, broker.snapshot({ scope: "game", entities, fields }));
  return [...cells].map(([id, row]) => [id, [...row].map(([e, c]) => [e, c.state, c.value])]);
}

// A cell's new value, told by a notice or left to its age.
async function change(w: ReturnType<typeof world>, { env, broker }: Over, turn: number) {
  const entity = String((turn * 7) % 40);
  const id = w.fields[turn % 3] as string;
  w.set(id, entity, turn * 100);
  if (id === "w.old") return env.advance(61_000);
  broker.invalidate("w", turn % 5 ? { entities: [entity], fields: [id] } : {});
  return env.advance(0);
}

async function check(w: ReturnType<typeof world>, over: Over, turn: number) {
  await change(w, over, turn);
  if (turn % 11 === 0) w.switchTo(turn % 2 ? "a" : "b");
  await over.env.advance(0);
  const entities = ids(turn % 4 ? 40 : 25 + (turn % 9));
  const fresh = await read(brokerOver(w), w.fields, entities);
  expect(await read(over, w.fields, entities)).toEqual(fresh);
}

describe("the broker's answers", () => {
  it("read as a new broker's after any changes", async () => {
    const w = world();
    const over = brokerOver(w);
    for (let turn = 1; turn <= 120; turn += 1) await check(w, over, turn);
  });
});
