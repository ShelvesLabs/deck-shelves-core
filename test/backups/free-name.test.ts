import { describe, expect, it } from "vitest";
import { freeNames, writeFirstFree } from "../../src/backups/free-name";

describe("the free names of a backup", () => {
  it("leave out only the names the folder holds", () => {
    const taken = new Set(["day-2.slvault", "day-3.slvault", "other.slvault"]);
    expect(freeNames("day", taken, 3)).toEqual(["day.slvault", "day-4.slvault", "day-5.slvault"]);
    expect(freeNames("day", new Set())).toHaveLength(5);
  });

  it("are written in turn until one is not taken", async () => {
    const asked: string[] = [];
    const written = await writeFirstFree(["a", "b", "c"], async (name) => {
      asked.push(name);
      return name === "a"
        ? { ok: false, error: "file_exists" }
        : { ok: false, error: "write_failed" };
    });
    expect(asked).toEqual(["a", "b"]);
    expect(written).toEqual({ done: { ok: false, error: "write_failed" }, name: "b" });
    expect(await writeFirstFree([], async () => ({ ok: true }))).toEqual({
      done: { ok: false, error: "file_exists" },
      name: "",
    });
  });
});
