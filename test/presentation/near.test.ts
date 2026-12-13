// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { observeNear } from "../../src/presentation/shelf/near";

type Heard<T> = (entries: T[]) => void;

// Observers that answer when the test says, each with the root it was made for.
function stubObservers() {
  const made: { root: Element | null; heard: Heard<unknown>; observed: Element[] }[] = [];
  let sized: Heard<unknown> = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observed: Element[] = [];
      constructor(heard: Heard<unknown>, options: { root: Element | null }) {
        made.push({ root: options.root, heard, observed: this.observed });
      }
      observe(el: Element) {
        this.observed.push(el);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(heard: Heard<unknown>) {
        sized = heard;
      }
      observe() {}
      unobserve() {}
    },
  );
  return { made, laidOut: (target: Element) => sized([{ target, contentRect: { height: 120 } }]) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("a row far from the view", () => {
  it("is observed by the box it scrolls in once it is put there, not by the page alone", () => {
    const o = stubObservers();
    const row = document.createElement("div");
    const holder = document.body.appendChild(document.createElement("div"));
    holder.append(row);
    const near = vi.fn();
    observeNear(row, near);
    expect(o.made.map((m) => m.root)).toEqual([null]);
    o.made[0]?.heard([{ isIntersecting: false, target: row }]);

    const box = document.body.appendChild(document.createElement("div"));
    box.style.overflowY = "auto";
    box.append(row);
    o.laidOut(row);
    const byBox = o.made.find((m) => m.root === box);
    expect(byBox?.observed).toEqual([row]);
    expect(near).not.toHaveBeenCalled();
    byBox?.heard([{ isIntersecting: true, target: row }]);
    expect(near).toHaveBeenCalledOnce();
  });

  it("draws at once where nothing can observe it", () => {
    const near = vi.fn();
    vi.stubGlobal("IntersectionObserver", undefined);
    observeNear(document.body.appendChild(document.createElement("div")), near);
    expect(near).toHaveBeenCalledOnce();
  });
});
