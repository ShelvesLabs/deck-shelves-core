import { describe, expect, it } from "vitest";
import { packed, unpacked } from "../../src/online/language-lists";
import { listed } from "../support/languages";

describe("a game's language lists as kept", () => {
  it.each([
    listed(["en", "fr", "pt-BR"], ["en"], []),
    { ...listed([]), complete: false },
    listed(["en", "vi", "ca", "ca-ES-valencia"], ["af"], ["en"]),
    listed(["en", "a,b", "c/d", "e:f", ""]),
  ])("read back as they were given: %j", (lists) => {
    expect(unpacked(packed(lists))).toEqual(lists);
  });

  it("hold each language once, the table's in its order", () => {
    expect(unpacked(packed(listed(["vi", "en", "en"])))?.interface).toEqual(["en", "vi"]);
  });

  // What a device already holds is read by the table's places, so they never move.
  it("keep the meaning of a text kept before", () => {
    expect(packed(listed(["en", "pt-BR", "vi"], ["en"], ["ja", "xh"]))).toBe("1/4ftla9/1/1kw:xh");
  });

  it.each(["", "1", "1/1/1", "2/1/1/1", "1/1/1/1/1", "1/-/1/1", "1//1/1"])(
    "are nothing in %j",
    (text) => {
      expect(unpacked(text)).toBeUndefined();
    },
  );
});
