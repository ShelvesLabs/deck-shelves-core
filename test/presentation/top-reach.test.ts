// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { reachAbove, scrollerOf } from "../../src/presentation/shelf/top-reach";

// The rects each box gives, by the box.
const rects = new Map<Element, { top: number; height: number }>();
function at(el: Element, top: number, height: number) {
  rects.set(el, { top, height });
  return el;
}

function div(parent: Element) {
  return parent.appendChild(document.createElement("div"));
}

// The Home's list with the area in it and its first row 131 px down.
function home() {
  const list = div(document.body);
  list.style.overflowY = "auto";
  const area = div(list);
  const shelf = div(area);
  at(list, 0, 800);
  at(shelf, 131, 400);
  return { list, area, shelf };
}

// A layer drawn behind the Home, before the area in the list, over the whole window.
const behind = (list: Element, area: Element) =>
  at(list.insertBefore(document.createElement("div"), area), 0, 800);

vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
  const { top, height } = rects.get(this) ?? { top: 0, height: 0 };
  return { top, height, bottom: top + height, left: 0, right: 1280, width: 1280 } as DOMRect;
});

afterEach(() => {
  rects.clear();
  document.body.replaceChildren();
});

describe("how far the first row's art reaches over a layer behind the Home", () => {
  it("is nothing without a layer that reaches past the row's top", () => {
    const { list, area, shelf } = home();
    expect(scrollerOf(shelf)).toBe(list);
    expect(reachAbove(shelf)).toBe(0);
    at(list.insertBefore(document.createElement("div"), area), 0, 100);
    expect(reachAbove(shelf)).toBe(0);
  });

  it("reaches the list's top over such a layer, the same with the list scrolled", () => {
    const { list, area, shelf } = home();
    behind(list, area);
    expect(reachAbove(shelf)).toBe(131);
    list.scrollTop = 200;
    at(shelf, -69, 400);
    at(list.firstElementChild as Element, -200, 800);
    expect(reachAbove(shelf)).toBe(131);
  });

  it("stops at the foot of a block above the row and leaves out boxes with no height", () => {
    const { list, area, shelf } = home();
    behind(list, area);
    at(list.insertBefore(document.createElement("div"), area), 0, 40);
    list.insertBefore(document.createElement("div"), area);
    expect(reachAbove(shelf)).toBe(91);
  });

  it("is nothing outside a list that scrolls", () => {
    const { list, area, shelf } = home();
    behind(list, area);
    list.style.overflowY = "";
    expect(reachAbove(shelf)).toBe(0);
  });
});
