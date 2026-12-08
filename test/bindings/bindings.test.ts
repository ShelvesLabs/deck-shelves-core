import { describe, expect, it } from "vitest";
import {
  buttonBindings,
  buttonError,
  buttonText,
  collisions,
  keyBindings,
  keyError,
  keepsDefaultButton,
  keyText,
} from "../../src/bindings/bindings";
import * as integrations from "../../src/integrations";
import { type CaptureEnd, capture, completes, listenBindings } from "../../src/bindings/input";
import type { ControllerButton, InputEvent } from "../../src/ports";
import { manualEnvironment } from "../support/fakes";

const pressOf = (name: string, button = 0): InputEvent => ({
  device: "controller",
  button,
  name: name as ControllerButton,
  pressed: true,
});
const keyOf = (code: string, modifiers = {}): InputEvent => ({
  device: "keyboard",
  code,
  pressed: true,
  repeat: false,
  modifiers: { ctrl: false, shift: false, alt: false, meta: false, ...modifiers },
});

function inputPort() {
  const heard = new Set<(e: InputEvent) => void>();
  return {
    subscribe(listener: (e: InputEvent) => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    press: (e: InputEvent) => {
      for (const l of [...heard]) l(e);
    },
  };
}

describe("a combination", () => {
  it("is refused empty, reserved, unknown or with a repeated name", () => {
    expect(buttonError("")).toBe("empty");
    expect(buttonError("X+A")).toBe("reserved");
    expect(buttonError("X+FOO")).toBe("unknown");
    expect(buttonError("X+Y+X")).toBe("duplicate");
    expect(buttonError("X+X")).toBeUndefined();
    expect(buttonError("l4+r5")).toBeUndefined();
    expect(keyError("Enter")).toBe("reserved");
    expect(keyError("ArrowUp")).toBe("unknown");
    expect(keyError("ControlLeft+KeyS")).toBeUndefined();
  });

  it("collides with another of the same names in any order, a double press apart", () => {
    const bound = {
      cardHideRemove: "X+Y",
      cardHighlightToggle: "Y+X",
      cardQuickLaunch: "SELECT",
      navSearch: "VIEW",
      navSideNav: "L1+L1",
      navSidecarOpen: "L1+L1",
      navSidecarClose: "L1",
    };
    expect(collisions(bound)).toEqual([
      ["cardHideRemove", "cardHighlightToggle"],
      ["cardQuickLaunch", "navSearch"],
      ["navSideNav", "navSidecarOpen"],
    ]);
    expect(collisions({ navSearch: "KeyA", navSideNav: "KeyA" }, true)).toEqual([
      ["navSearch", "navSideNav"],
    ]);
  });

  it("reads as its names, a double press with ×2, and a key by its letter", () => {
    expect(buttonText("l1+r1")).toBe("L1 + R1");
    expect(buttonText("L1+L1")).toBe("L1 ×2");
    expect(keyText("ControlLeft+ShiftLeft+KeyS")).toBe("CTRL + SHIFT + S");
    expect(keyText("Digit1+Digit1")).toBe("1 ×2");
  });

  it("takes the defaults, the disabled ones and the card switch into account", () => {
    expect(buttonBindings({})).toEqual({
      cardHideRemove: "X",
      cardHighlightToggle: "Y",
      cardQuickLaunch: "VIEW",
      navSearch: "L1+R1",
      navSideNav: "L1+L1",
      navSidecarOpen: "DPAD_RIGHT+DPAD_RIGHT",
      navSidecarClose: "DPAD_LEFT",
    });
    const doc = {
      buttonBindings: { cardHideRemove: null, navSearch: "" },
      buttonBindingsDisabled: ["navSideNav"],
      cardActionShortcutsEnabled: false,
    };
    expect(buttonBindings(doc)).toMatchObject({
      cardHighlightToggle: null,
      navSearch: "L1+R1",
      navSideNav: null,
    });
    expect(buttonBindings({ buttonBindings: { cardHideRemove: null } }).cardHideRemove).toBeNull();
    expect(keyBindings({}).navSidecarOpen).toBe("ControlLeft+ShiftLeft+KeyS");
    expect(keyBindings({ keyboardBindings: { navSidecarOpen: null } }).navSidecarOpen).toBeNull();
  });

  it("tells whether an action keeps its controller default, from the integrations entry too", () => {
    const changed = {
      buttonBindings: { navSidecarOpen: "L4" },
      buttonBindingsDisabled: ["navSidecarClose"],
    };
    expect(keepsDefaultButton({}, "navSidecarOpen")).toBe(true);
    expect(keepsDefaultButton({ buttonBindings: { navSidecarOpen: "" } }, "navSidecarOpen")).toBe(
      true,
    );
    expect(keepsDefaultButton(changed, "navSidecarOpen")).toBe(false);
    expect(keepsDefaultButton(changed, "navSidecarClose")).toBe(false);
    expect(integrations.keepsDefaultButton).toBe(keepsDefaultButton);
    expect(integrations.buttonBindings(changed).navSidecarOpen).toBe("L4");
    expect(integrations.DEFAULT_BUTTONS.navSidecarClose).toBe("DPAD_LEFT");
  });
});

describe("matching", () => {
  it("counts a double press within 300 ms and a chord within 200 ms", () => {
    expect(completes(["X"], "X", 0, new Map())).toBe(true);
    expect(completes(["L1", "L1"], "L1", 1_000, new Map([["L1", 750]]))).toBe(true);
    expect(completes(["L1", "L1"], "L1", 1_000, new Map([["L1", 600]]))).toBe(false);
    expect(completes(["L1", "R1"], "R1", 1_000, new Map([["L1", 850]]))).toBe(true);
    expect(completes(["L1", "R1"], "R1", 1_000, new Map([["L1", 700]]))).toBe(false);
    expect(
      completes(["ControlLeft", "KeyS"], "KeyS", 9_000, new Map(), (c) => c === "ControlLeft"),
    ).toBe(true);
  });

  it("runs each action whose combination a press completes, and no key while typing", async () => {
    const env = manualEnvironment(10_000);
    const input = inputPort();
    const acted: string[] = [];
    let typing = false;
    const stop = listenBindings({
      input,
      environment: env,
      document: () => ({ buttonBindings: { cardHideRemove: "L4", navSideNav: "L1+L1" } }),
      act: (action, device) => {
        acted.push(`${action} ${device}`);
        return true;
      },
      typing: () => typing,
    });
    input.press(pressOf("L4"));
    input.press(pressOf("L1"));
    await env.advance(100);
    input.press(pressOf("L1"));
    input.press(keyOf("KeyS", { ctrl: true, shift: true }));
    await env.advance(500);
    input.press(keyOf("ControlLeft"));
    input.press(keyOf("ShiftLeft"));
    input.press(keyOf("KeyS"));
    typing = true;
    input.press(keyOf("ControlLeft"));
    input.press(keyOf("ShiftLeft"));
    input.press(keyOf("KeyS"));
    stop();
    input.press(pressOf("L4"));
    expect(acted).toEqual([
      "cardHideRemove controller",
      "navSideNav controller",
      "navSidecarOpen keyboard",
      "navSidecarOpen keyboard",
    ]);
  });
});

describe("the capture", () => {
  it("keeps presses within 300 ms, up to three, after the first 250 ms", async () => {
    const env = manualEnvironment(0);
    const input = inputPort();
    const ends: CaptureEnd[] = [];
    const heard: unknown[] = [];
    capture({ input, environment: env, end: (e) => ends.push(e), heard: (p) => heard.push(p) });
    input.press(pressOf("X", 2));
    await env.advance(300);
    input.press(pressOf("L4", 44));
    await env.advance(200);
    input.press(pressOf("L4", 44));
    await env.advance(300);
    expect(ends).toEqual([{ kind: "kept", combo: "L4+L4" }]);
    expect(heard.at(-1)).toEqual({ number: 44, name: "L4" });
  });

  it("ends at the third name, cancels with B, Escape or ten idle seconds, and refuses a reserved key", async () => {
    const env = manualEnvironment(0);
    const input = inputPort();
    const ends: CaptureEnd[] = [];
    const end = (e: CaptureEnd) => ends.push(e);
    capture({ input, environment: env, end });
    await env.advance(300);
    for (const name of ["L1", "R1", "Y"]) input.press(pressOf(name));
    capture({ input, environment: env, end });
    input.press(pressOf("B"));
    capture({ input, environment: env, end, keyboard: true });
    await env.advance(300);
    input.press(keyOf("Enter"));
    capture({ input, environment: env, end, keyboard: true });
    await env.advance(300);
    input.press(keyOf("Escape"));
    capture({ input, environment: env, end });
    await env.advance(10_000);
    expect(ends).toEqual([
      { kind: "kept", combo: "L1+R1+Y" },
      { kind: "cancelled" },
      { kind: "reserved" },
      { kind: "cancelled" },
      { kind: "cancelled" },
    ]);
  });

  it("shows an unnamed press by its number and joins nothing of it", async () => {
    const env = manualEnvironment(0);
    const input = inputPort();
    const heard: unknown[] = [];
    const parts: unknown[] = [];
    capture({
      input,
      environment: env,
      end: () => {},
      heard: (p) => heard.push(p),
      parts: (p) => parts.push(p),
    });
    await env.advance(300);
    input.press({ device: "controller", button: 77, pressed: true });
    input.press(pressOf("A", 0));
    expect(heard).toEqual([
      { number: 77, name: undefined },
      { number: 0, name: undefined },
    ]);
    expect(parts).toEqual([]);
  });
});
