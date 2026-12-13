import { describe, expect, it } from "vitest";
import { recoveryWarnBytes } from "../../src/settings/data";

const MB = 1024 * 1024;

describe("the Data category", () => {
  it("warns past 200 MB unless the user set a whole number from 50 to 2,000", () => {
    expect(recoveryWarnBytes({})).toBe(200 * MB);
    expect(recoveryWarnBytes({ recoveryWarnMegabytes: 500 })).toBe(500 * MB);
    expect(recoveryWarnBytes({ recoveryWarnMegabytes: 10 })).toBe(50 * MB);
    expect(recoveryWarnBytes({ recoveryWarnMegabytes: 9000 })).toBe(2000 * MB);
    expect(recoveryWarnBytes({ recoveryWarnMegabytes: 99.6 })).toBe(100 * MB);
    expect(recoveryWarnBytes({ recoveryWarnMegabytes: "300" })).toBe(200 * MB);
  });
});
