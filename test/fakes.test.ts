import { describe, expect, it } from "vitest";
import { BackendError } from "../src/ports";
import { manualEnvironment, memoryStorage, scriptedBackend } from "./support/fakes";

describe("in-memory ports", () => {
  it("answers calls with named arguments and tells the failures apart", async () => {
    const backend = scriptedBackend({
      echo: ({ text }) => text,
      busy: () => {
        throw new BackendError("not-ready");
      },
    });
    expect(await backend.call("echo", { text: "hi" })).toBe("hi");
    await expect(backend.call("busy")).rejects.toMatchObject({ reason: "not-ready" });
    await expect(backend.call("missing")).rejects.toMatchObject({ reason: "failed" });
    const heard: unknown[] = [];
    const stop = backend.on("changed", (payload) => heard.push(payload));
    backend.emit("changed", 1);
    stop();
    backend.emit("changed", 2);
    expect(heard).toEqual([1]);
    const environment = manualEnvironment();
    const late = new Promise((resolve) => environment.timers.set(8_000, () => resolve("late")));
    await environment.advance(8_000);
    expect(await late).toBe("late");
  });

  it("writes, reads and removes copies of JSON values", async () => {
    const storage = memoryStorage();
    const value = { a: [1] };
    await storage.write("k", value);
    value.a.push(2);
    expect(await storage.read("k")).toEqual({ a: [1] });
    await storage.remove("k");
    expect(await storage.read("k")).toBeUndefined();
  });
});
