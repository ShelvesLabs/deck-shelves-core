import { describe, expect, it } from "vitest";
import { noticeStamp, noticeTimeOf } from "../../src/presentation/dates";
import type { Presentation } from "../../src/presentation/facade";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// 15 December 2026, 14:35 in São Paulo.
const NOW = Date.UTC(2026, 11, 15, 17, 35);

const clock = (zone: string) => ({ now: () => NOW, timeZoneName: () => zone });

function facadeAt(locale: string): Presentation {
  const environment = { clock: clock("America/Sao_Paulo"), locale: { current: () => locale } };
  return { ports: { environment } } as unknown as Presentation;
}

describe("a notice's time", () => {
  it("writes the hour for today, the day and month for this year, and the year for an earlier one", () => {
    const here = clock("America/Sao_Paulo");
    expect(noticeStamp("pt-BR", here, NOW - 2 * HOUR)).toBe("12:35");
    expect(noticeStamp("pt-BR", here, NOW - 14 * HOUR)).toBe("0:35");
    expect(noticeStamp("pt-BR", here, NOW - 15 * HOUR)).toBe("14 de dez.");
    expect(noticeStamp("pt-BR", here, NOW - 400 * 24 * HOUR)).toBe("10 de nov. de 2025");
  });

  it("follows the user's language and the place's zone", () => {
    const here = clock("America/Sao_Paulo");
    expect(noticeStamp("en-US", here, NOW - 2 * HOUR)).toBe("12:35 PM");
    expect(noticeStamp("en-US", here, NOW - 2 * 24 * HOUR)).toBe("Dec 13");
    expect(noticeStamp("pt-BR", clock("Asia/Tokyo"), NOW - 2 * HOUR)).toBe("0:35");
  });

  it("says only how long ago in its first hour, and when it came after it", () => {
    const time = noticeTimeOf(facadeAt("pt-BR"));
    expect(time(NOW - 5 * MINUTE)).toBe("há 5 minutos");
    expect(time(NOW - 3 * HOUR)).toBe("há 3 horas · 11:35");
    expect(time(NOW - 2 * 24 * HOUR)).toBe("anteontem · 13 de dez.");
  });
});
