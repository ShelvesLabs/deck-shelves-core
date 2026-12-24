// Bindings acted on over the Input port, and the capture of a new combination from it.
import type { EnvironmentPort, InputEvent, InputPort } from "../ports";
import {
  type BindingAction,
  buttonBindings,
  buttonName,
  buttonParts,
  isReservedKey,
  keyBindings,
  keyParts,
  NAV_ACTIONS,
} from "./bindings";

type Doc = Record<string, unknown>;

const DOUBLE_MS = 300;
const CHORD_MS = 200;
// The Input port and the card with the focus both tell a press, this close to each other.
const SAME_PRESS_MS = 60;
// The order one press picks among the card's actions, which are taken before the others.
const CARD_ORDER = ["cardQuickLaunch", "cardHideRemove", "cardHighlightToggle"] as const;
const ORDER: readonly BindingAction[] = [...CARD_ORDER, ...NAV_ACTIONS];
const isCardAction = (action: BindingAction) => ORDER.indexOf(action) < CARD_ORDER.length;
const MODIFIERS: Readonly<Record<string, "ctrl" | "shift" | "alt">> = {
  ControlLeft: "ctrl",
  ControlRight: "ctrl",
  ShiftLeft: "shift",
  ShiftRight: "shift",
  AltLeft: "alt",
  AltRight: "alt",
};

/** When a button or key was last pressed. */
type Earlier = Pick<ReadonlyMap<string, number>, "get">;

/** Whether one press, after the earlier ones, completes a combination. */
export function completes(
  parts: readonly string[],
  name: string,
  now: number,
  earlier: Earlier,
  held: (name: string) => boolean = () => false,
): boolean {
  if (parts.length === 0 || !parts.includes(name)) return false;
  if (parts.length === 1) return parts[0] === name;
  if (parts.length === 2 && parts[0] === parts[1]) {
    const last = earlier.get(name);
    return last !== undefined && now - last <= DOUBLE_MS;
  }
  return parts.every(
    (part) =>
      part === name ||
      held(part) ||
      now - (earlier.get(part) ?? Number.NEGATIVE_INFINITY) <= CHORD_MS,
  );
}

interface Press {
  readonly at: number;
  readonly by: "port" | "card";
  /** When the button was pressed before. */
  readonly before?: number;
}

/** A press taken: when each button was pressed before it, and whether it was told already. */
interface Taken extends Earlier {
  readonly told: boolean;
}

/** The presses of the buttons, each counted once when the port and the card both tell it. */
export function buttonPresses() {
  const heard = new Map<string, Press>();
  return {
    take(name: string, now: number, by: Press["by"]): Taken {
      const last = heard.get(name);
      const told = last !== undefined && last.by !== by && now - last.at < SAME_PRESS_MS;
      const press = told ? last : { at: now, by, before: last?.at };
      heard.set(name, press);
      return {
        told,
        get: (button) => (button === name ? press.before : heard.get(button)?.at),
      };
    },
  };
}

export type ButtonPresses = ReturnType<typeof buttonPresses>;

const completedBy = (doc: Doc, name: string, now: number, earlier: Earlier) => {
  const bound = buttonBindings(doc);
  return (action: BindingAction) => {
    const combo = bound[action];
    return !!combo && completes(buttonParts(combo), name, now, earlier);
  };
};

/** The one action of the card's that a press completes. */
export const cardActionAt = (doc: Doc, name: string, now: number, earlier: Earlier) =>
  CARD_ORDER.find(completedBy(doc, name, now, earlier));

export interface BindingListenOptions {
  readonly input: InputPort;
  readonly environment: Pick<EnvironmentPort, "clock">;
  readonly document: () => Doc | undefined;
  /** Runs the action; answers whether it acted. */
  readonly act: (action: BindingAction, device: "controller" | "keyboard") => boolean;
  /** Whether a text field has the focus, when keys go to it. */
  readonly typing?: () => boolean;
  /** The buttons' presses, when something else tells them too. */
  readonly presses?: ButtonPresses;
}

/** Hears the Input port and runs each action whose combination a press completes. */
export function listenBindings(options: BindingListenOptions): () => void {
  const presses = options.presses ?? buttonPresses();
  const keys = new Map<string, number>();
  return options.input.subscribe((event: InputEvent) => {
    if (!event.pressed) return;
    const doc = options.document();
    if (!doc) return;
    const now = options.environment.clock.now();
    if (event.device === "controller") {
      if (!event.name) return;
      const name = buttonName(event.name);
      const taken = presses.take(name, now, "port");
      const completed = completedBy(doc, name, now, taken);
      // The card that told the press already ran its own action.
      const ran = (action: BindingAction) => taken.told && isCardAction(action);
      ORDER.find(
        (action) => completed(action) && (ran(action) || options.act(action, "controller")),
      );
      return;
    }
    if (event.repeat || options.typing?.()) return;
    const held = (code: string) => {
      const flag = MODIFIERS[code];
      return flag !== undefined && event.modifiers[flag];
    };
    const bound = keyBindings(doc);
    for (const action of ORDER) {
      const combo = bound[action];
      if (
        combo &&
        completes(keyParts(combo), event.code, now, keys, held) &&
        options.act(action, "keyboard")
      )
        break;
    }
    keys.set(event.code, now);
  });
}

const GRACE_MS = 250;
const WINDOW_MS = 300;
const MOST = 3;
const IDLE_MS = 10_000;
const CAPTURED = new Set([
  "X",
  "Y",
  "L1",
  "R1",
  "L2",
  "R2",
  "L3",
  "R3",
  "L4",
  "R4",
  "L5",
  "R5",
  "VIEW",
  "DPAD_UP",
  "DPAD_DOWN",
  "DPAD_LEFT",
  "DPAD_RIGHT",
]);

export type CaptureEnd =
  | { readonly kind: "kept"; readonly combo: string }
  | { readonly kind: "reserved" }
  | { readonly kind: "cancelled" };

export interface CaptureOptions {
  readonly input: InputPort;
  readonly environment: Pick<EnvironmentPort, "clock" | "timers">;
  /** Keys in place of buttons. */
  readonly keyboard?: boolean;
  /** Every press heard, named or not, for the screen to show. */
  readonly heard?: (press: { readonly number?: number; readonly name?: string }) => void;
  readonly parts?: (parts: readonly string[]) => void;
  readonly end: (end: CaptureEnd) => void;
}

/** Waits for a combination: presses within 300 ms of each other, up to three; B or Escape cancels,
 *  a reserved one ends with its error, 10 s without a press cancels. The answer stops waiting. */
export function capture(options: CaptureOptions): () => void {
  const { environment } = options;
  const started = environment.clock.now();
  let parts: string[] = [];
  let last = 0;
  let done = false;
  let cancelKeep: (() => void) | undefined;
  const finish = (end: CaptureEnd) => {
    if (done) return;
    done = true;
    cancelKeep?.();
    stopIdle();
    unhear();
    options.end(end);
  };
  const keep = () => finish({ kind: "kept", combo: parts.join("+") });
  const add = (name: string, now: number) => {
    if (parts.length > 0 && now - last > WINDOW_MS) return;
    cancelKeep?.();
    parts = [...parts, name];
    last = now;
    options.parts?.(parts);
    if (parts.length >= MOST) keep();
    else cancelKeep = environment.timers.set(WINDOW_MS, keep);
  };
  const stopIdle = environment.timers.set(IDLE_MS, () => finish({ kind: "cancelled" }));
  const unhear = options.input.subscribe((event) => {
    if (done || !event.pressed) return;
    const now = environment.clock.now();
    const early = now - started < GRACE_MS;
    if (event.device === "controller") {
      const named = event.name ? buttonName(event.name) : undefined;
      if (named === "B") return finish({ kind: "cancelled" });
      // A goes on to the dialog's own button; the face and system buttons are never captured.
      const name = named && CAPTURED.has(named) ? named : undefined;
      if (options.keyboard) return;
      options.heard?.({ number: event.button, name });
      if (!early && name) add(name, now);
      return;
    }
    if (event.repeat || early) return;
    if (event.code === "Escape") return finish({ kind: "cancelled" });
    if (!options.keyboard) return;
    if (isReservedKey(event.code)) return finish({ kind: "reserved" });
    add(event.code, now);
  });
  return () => finish({ kind: "cancelled" });
}
