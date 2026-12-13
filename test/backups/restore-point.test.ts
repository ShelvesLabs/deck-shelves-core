import { describe, expect, it } from "vitest";
import { goingOnWithout, restorePointQuestion } from "../../src/backups/restore-point";

describe("the restore point question", () => {
  it("says no with no screen to ask, or when the screen fails to", async () => {
    const question = restorePointQuestion();
    expect(await question.ask()).toBe(false);
    const stop = question.answerWith(() => Promise.reject(new Error("closed")));
    expect(await question.ask()).toBe(false);
    stop();
  });

  it("asks the screen that answered last, until it takes the answer back", async () => {
    const question = restorePointQuestion();
    const first = question.answerWith(async () => true);
    const second = question.answerWith(async () => false);
    first();
    expect(await question.ask()).toBe(false);
    second();
    expect(await question.ask()).toBe(false);
  });

  it("runs once more without the restore point only after a yes", async () => {
    const runs: boolean[] = [];
    const run = async (unprotected: boolean) => {
      runs.push(unprotected);
      return unprotected ? { ok: true } : { ok: false, error: "no_restore_point" };
    };
    expect(await goingOnWithout(run, async () => false)).toEqual({
      ok: false,
      error: "no_restore_point",
    });
    expect(await goingOnWithout(run, async () => true)).toEqual({ ok: true });
    expect(runs).toEqual([false, false, true]);
    const asked: string[] = [];
    const other = async () => ({ ok: false, error: "write_failed" });
    await goingOnWithout(other, async () => asked.push("asked") > 0);
    expect(asked).toEqual([]);
  });
});
