// @vitest-environment jsdom
// The card's three actions by the controller's buttons, their combinations and the keyboard. A
// place leaves a press on a card to it, or tells it to the Input port too, in either order.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ControllerButton } from "../../src/ports";
import type { Doc } from "../../src/settings/values";
import { byName, drawHome, focusOn, pressOn } from "../support/rows";

const CARD = 103;
// The buttons a card hears by itself, as the place names them.
const NATIVE = {
  X: "SECONDARY",
  Y: "OPTIONS",
  L2: "TRIGGER_LEFT",
  R2: "TRIGGER_RIGHT",
  VIEW: "SELECT",
} as const;
const ORDERS = ["card alone", "card first", "port first"] as const;
type Order = (typeof ORDERS)[number];

// Three games, the last one CARD, then View more.
const LIMITED = byName("a", { limit: 3 });
const NO_MODIFIERS = { ctrl: false, shift: false, alt: false, meta: false };
const keyboard = { device: "keyboard", pressed: true, repeat: false } as const;

async function home(fields: Doc) {
  const doc = { enabled: true, shelves: [byName("a")], ...fields };
  const h = await drawHome(doc, { input: "no-keyboard", quick: { [CARD]: "play" } });
  opened.push(h);
  const card = h.card("a", CARD);
  await act(async () => focusOn(card));
  const toPort = (name: ControllerButton) =>
    h.sendInput({ device: "controller", button: 0, name, pressed: true });
  const toCard = async (name: ControllerButton) => {
    const button = NATIVE[name as keyof typeof NATIVE];
    if (button) await act(async () => pressOn(card, button));
  };
  // A button the card does not hear is always the port's to tell.
  const tellers = (name: ControllerButton) => ({
    "card alone": [name in NATIVE ? toCard : toPort],
    "card first": [toCard, toPort],
    "port first": [toPort, toCard],
  });
  return {
    h,
    async press(name: ControllerButton, order: Order = "port first") {
      for (const tell of tellers(name)[order]) {
        await tell(name);
        await h.env.advance(5);
      }
      await h.env.advance(70);
      await h.flush();
    },
    async key(code: string) {
      await h.sendInput({ ...keyboard, code, modifiers: NO_MODIFIERS });
      await h.flush();
    },
    /** What the presses did to the card, in order. */
    did() {
      const shelf = (h.saved().shelves as Doc[] | undefined)?.[0];
      return {
        hidden: shelf?.hiddenAppIds ?? [],
        highlighted: shelf?.highlightedAppIds ?? [],
        launched: h.calls.filter((call) => call === `play ${CARD}`).length,
      };
    },
  };
}

const opened: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const h of opened.splice(0)) await h.close();
});

const NOTHING = { hidden: [], highlighted: [], launched: 0 };
const HIDDEN = { ...NOTHING, hidden: [CARD] };
const HIGHLIGHTED = { ...NOTHING, highlighted: [CARD] };

describe.each(ORDERS)("a press told to the %s", (order) => {
  it("runs each action once by its own button", async () => {
    const x = await home({});
    await x.press("X", order);
    expect(x.did()).toEqual(HIDDEN);
    const y = await home({});
    await y.press("Y", order);
    expect(y.did()).toEqual(HIGHLIGHTED);
    const view = await home({});
    await view.press("VIEW", order);
    expect(view.did()).toEqual({ ...NOTHING, launched: 1 });
  });

  it("runs only the combination it completes, not the action of the button alone", async () => {
    const p = await home({ buttonBindings: { cardHideRemove: "X+Y" } });
    await p.press("X", order);
    expect(p.did()).toEqual(NOTHING);
    await p.press("Y", order);
    expect(p.did()).toEqual(HIDDEN);
    await p.h.env.advance(1_000);
    await p.press("Y", order);
    expect(p.did()).toEqual({ ...HIDDEN, highlighted: [CARD] });
  });

  it("is one press of a double one", async () => {
    const p = await home({ buttonBindings: { cardHideRemove: "Y+Y", cardHighlightToggle: null } });
    await p.press("Y", order);
    expect(p.did()).toEqual(NOTHING);
    await p.press("Y", order);
    expect(p.did()).toEqual(HIDDEN);
  });

  it("runs the first of two actions it completes, quick launch before the others", async () => {
    const p = await home({ buttonBindings: { cardHideRemove: "Y", cardHighlightToggle: "X+Y" } });
    await p.press("X", order);
    await p.press("Y", order);
    expect(p.did()).toEqual(HIDDEN);
    const q = await home({ buttonBindings: { cardHideRemove: "X+VIEW" } });
    await q.press("X", order);
    await q.press("VIEW", order);
    expect(q.did()).toEqual({ ...NOTHING, launched: 1 });
  });
});

describe.each(ORDERS)("a combination told to the %s", (order) => {
  it.each<[string, readonly ControllerButton[]]>([
    ["L3", ["L3"]],
    ["R3", ["R3"]],
    ["L4", ["L4"]],
    ["L5", ["L5"]],
    ["R4", ["R4"]],
    ["R5", ["R5"]],
    ["L2+R2", ["L2", "R2"]],
    ["X+Y", ["X", "Y"]],
    ["X+X", ["X", "X"]],
    ["Y+Y", ["Y", "Y"]],
  ])("runs the action of %s, and nothing with the card shortcuts off", async (combo, names) => {
    const buttonBindings = { cardHideRemove: combo, cardHighlightToggle: null };
    const p = await home({ buttonBindings });
    for (const name of names) await p.press(name, order);
    expect(p.did()).toEqual(HIDDEN);
    const off = await home({ buttonBindings, cardActionShortcutsEnabled: false });
    for (const name of names) await off.press(name, order);
    expect(off.did()).toEqual(NOTHING);
  });
});

describe("a key bound to a card's action", () => {
  it.each([
    ["its default button", {}],
    ["no button", { buttonBindings: { cardHideRemove: null } }],
    ["another button", { buttonBindings: { cardHideRemove: "L4" } }],
  ])("runs it beside %s", async (_, fields) => {
    const p = await home({ ...fields, keyboardBindings: { cardHideRemove: "KeyF" } });
    await p.key("KeyF");
    expect(p.did()).toEqual(HIDDEN);
  });

  it("runs nothing while it is cleared, or on a card that is not a game's", async () => {
    const cleared = await home({ keyboardBindings: { cardHideRemove: null } });
    await cleared.key("KeyF");
    expect(cleared.did()).toEqual(NOTHING);
    const p = await home({ keyboardBindings: { cardHideRemove: "KeyF" }, shelves: [LIMITED] });
    const more = p.h.shelfOf("a").querySelector('[data-ds-card="more"]') as Element;
    await act(async () => void more.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    await p.key("KeyF");
    expect(p.did()).toEqual(NOTHING);
  });

  it("does nothing with the card shortcuts off, or in a text field", async () => {
    const keyboardBindings = { cardHideRemove: "KeyF" };
    const off = await home({ keyboardBindings, cardActionShortcutsEnabled: false });
    await off.key("KeyF");
    expect(off.did()).toEqual(NOTHING);
    const p = await home({ keyboardBindings });
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    await act(async () => focusOn(p.h.card("a", CARD)));
    await p.key("KeyF");
    field.remove();
    expect(p.did()).toEqual(NOTHING);
  });
});
