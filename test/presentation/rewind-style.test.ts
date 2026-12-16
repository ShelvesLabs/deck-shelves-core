import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rewindCss } from "../../src/presentation/rewind/style";

const PLUGIN = ':where([data-sh-plugin="io.github.shelveslabs.deck-shelves"])';
const SQUARE = '[data-rw-orientation="square"]';

// Every top-level rule, @media and @keyframes whole, on one line and without comments.
const rulesOf = (css: string) =>
  (css.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+\{(?:[^{}]|\{[^{}]*\})*\}/g) ?? []).map((r) =>
    r.trim().replace(/\s+/g, " "),
  );

const square = (rule: string) => rule.includes(SQUARE);
// The Home's card and the export's preview are not slides.
const slides = (rule: string) => !/ds-rewind-notice|ds-rewind-export/.test(rule);

describe("the recap's slides stylesheet", () => {
  it("draws the wide and the tall slides with the rules kept beside it", () => {
    const kept = readFileSync(join(import.meta.dirname, "../fixtures/rewind/slides.css"), "utf8");
    const drawn = rulesOf(rewindCss).filter((r) => !square(r) && slides(r));
    expect(drawn).toEqual(kept.trimEnd().split("\n"));
  });

  it("scopes every square rule to the square slide alone", () => {
    const own = rulesOf(rewindCss).filter(square);
    expect(own.length).toBeGreaterThan(0);
    for (const rule of own) {
      const selectors = rule.slice(0, rule.indexOf("{")).split(PLUGIN).slice(1);
      expect(selectors.every((s) => s.includes(SQUARE))).toBe(true);
    }
  });
});

describe("the Home's card of a new edition", () => {
  const rule = (selector: string) =>
    rulesOf(rewindCss).find((r) => r.startsWith(`${PLUGIN} ${selector} {`)) ?? "";

  it("stands about as tall as a shelf of cards, its content in the middle", () => {
    expect(rule(".ds-rewind-notice")).toContain("min-height: calc(var(--ds-card-h, 201px) + 2em)");
    expect(rule(".ds-rewind-notice")).toContain("justify-content: center");
  });

  it("draws the recap's symbol larger on the Home than in a toast's picture", () => {
    expect(rule(".ds-rewind-notice__art")).toContain("height: 3em");
    expect(rule(".ds-rewind-notice .ds-rewind-notice__art")).toContain("height: 4.5em");
  });
});

describe("the story's dialog", () => {
  it("takes the whole room between the client's top bar and its footer, with no corner", () => {
    const modal = rulesOf(rewindCss).find((r) => r.includes(".sh-modal:has(.ds-rewind-story) {"));
    for (const part of ["width: 100cqw", "height: 100cqh", "max-width: none", "max-height: none"])
      expect(modal).toContain(part);
    expect(modal).toContain("border-radius: 0");
  });
});
