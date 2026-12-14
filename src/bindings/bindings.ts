// The combinations saved for the card's three actions and the four navigation ones: their names,
// defaults and checks, for the controller and for the keyboard.
type Doc = Record<string, unknown>;

export const CARD_ACTIONS = ["cardHideRemove", "cardHighlightToggle", "cardQuickLaunch"] as const;
export const NAV_ACTIONS = [
  "navSearch",
  "navSideNav",
  "navSidecarOpen",
  "navSidecarClose",
] as const;
export const ACTIONS = [...CARD_ACTIONS, ...NAV_ACTIONS] as const;
/** A card or navigation action a button or key combination can be bound to. */
export type BindingAction = (typeof ACTIONS)[number];

/**
 * The controller combination each action has until the user changes it, as button names joined by
 * `+`.
 */
export const DEFAULT_BUTTONS: Readonly<Record<BindingAction, string>> = {
  cardHideRemove: "X",
  cardHighlightToggle: "Y",
  cardQuickLaunch: "VIEW",
  navSearch: "L1+R1",
  navSideNav: "L1+L1",
  navSidecarOpen: "DPAD_RIGHT+DPAD_RIGHT",
  navSidecarClose: "DPAD_LEFT",
};

export const DEFAULT_KEYS: Readonly<Record<BindingAction, string | null>> = {
  cardHideRemove: null,
  cardHighlightToggle: null,
  cardQuickLaunch: null,
  navSearch: null,
  navSideNav: null,
  navSidecarOpen: "ControlLeft+ShiftLeft+KeyS",
  navSidecarClose: null,
};

/** The buttons a combination may name, and the names that mean the same one. */
export const BUTTONS: readonly string[] = [
  "A",
  "B",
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
  "MENU",
  "DPAD_UP",
  "DPAD_DOWN",
  "DPAD_LEFT",
  "DPAD_RIGHT",
];
const ALIASES: Readonly<Record<string, string>> = {
  SELECT: "VIEW",
  START: "MENU",
  LSTICK: "L3",
  RSTICK: "R3",
};
// The system still acts on these during a chord, so binding them risks a stuck state.
const RESERVED_BUTTONS = new Set(["A", "B", "MENU", "START", "STEAM", "SCREENSHOT"]);

const LETTERS = Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`);
const DIGITS = Array.from({ length: 10 }, (_, i) => `Digit${i}`);
const FUNCTION_KEYS = Array.from({ length: 12 }, (_, i) => `F${i + 1}`);
// Arrow keys are left out: the client turns them into D-pad moves before the page sees them.
const KEYS = new Set([
  ...LETTERS,
  ...DIGITS,
  ...FUNCTION_KEYS,
  "Space",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
  "Backslash",
  "Backquote",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
]);
const RESERVED_KEYS = new Set(["Escape", "Enter"]);

export type BindingError = "empty" | "reserved" | "unknown" | "duplicate";

const parts = (combo: string, upper: boolean) =>
  combo
    .split("+")
    .map((p) => (upper ? p.trim().toUpperCase() : p.trim()))
    .filter(Boolean);

function check(names: string[], reserved: Set<string>, known: (name: string) => boolean) {
  if (names.length === 0) return "empty";
  for (const name of names) {
    if (reserved.has(name)) return "reserved";
    if (!known(name)) return "unknown";
  }
  if (names.length > 2 && new Set(names).size !== names.length) return "duplicate";
  return undefined;
}

export const isButton = (name: string) => BUTTONS.includes(name) || name in ALIASES;

/** Why a controller combination is refused, or nothing. */
export function buttonError(combo: string | null | undefined): BindingError | undefined {
  return check(parts(combo ?? "", true), RESERVED_BUTTONS, isButton);
}

export function keyError(combo: string | null | undefined): BindingError | undefined {
  return check(parts(combo ?? "", false), RESERVED_KEYS, (name) => KEYS.has(name));
}

export const isReservedKey = (code: string) => RESERVED_KEYS.has(code);

/** A combination as the screens write it: the names with a plus, a double press with ×2. */
export function buttonText(combo: string | null | undefined): string {
  const names = parts(combo ?? "", true);
  if (names.length === 2 && names[0] === names[1]) return `${names[0]} ×2`;
  return names.join(" + ");
}

function keyName(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Control")) return "CTRL";
  if (code.startsWith("Alt")) return "ALT";
  if (code.startsWith("Shift")) return "SHIFT";
  return code.toUpperCase();
}

export function keyText(combo: string | null | undefined): string {
  const codes = parts(combo ?? "", false);
  if (codes.length === 2 && codes[0] === codes[1]) return `${keyName(codes[0] as string)} ×2`;
  return codes.map(keyName).join(" + ");
}

const CARD = new Set<string>(CARD_ACTIONS);

/** The controller combination each action has: off when disabled or, for the card's, while the
 *  card shortcuts are off; a saved null clears a card one, an empty navigation one keeps its
 *  default. */
export function buttonBindings(doc: Doc): Record<BindingAction, string | null> {
  const saved = (doc.buttonBindings ?? {}) as Doc;
  const off = new Set(Array.isArray(doc.buttonBindingsDisabled) ? doc.buttonBindingsDisabled : []);
  const cardsOn = doc.cardActionShortcutsEnabled !== false;
  const out = {} as Record<BindingAction, string | null>;
  for (const action of ACTIONS) {
    const value = saved[action];
    if ((CARD.has(action) && !cardsOn) || off.has(action)) out[action] = null;
    else if (CARD.has(action))
      out[action] = value === undefined ? DEFAULT_BUTTONS[action] : (value as string | null);
    else out[action] = typeof value === "string" && value ? value : DEFAULT_BUTTONS[action];
  }
  return out;
}

/** Whether the action's controller combination is its default, which a place's own gesture may
 *  stand for. */
export const keepsDefaultButton = (doc: Doc, action: BindingAction): boolean =>
  buttonBindings(doc)[action] === DEFAULT_BUTTONS[action];

/** The keyboard combination each action has; a saved null is a cleared one. */
export function keyBindings(doc: Doc): Record<BindingAction, string | null> {
  const saved = (doc.keyboardBindings ?? {}) as Doc;
  const off = new Set(
    Array.isArray(doc.keyboardBindingsDisabled) ? doc.keyboardBindingsDisabled : [],
  );
  const cardsOn = doc.cardActionShortcutsEnabled !== false;
  const out = {} as Record<BindingAction, string | null>;
  for (const action of ACTIONS) {
    if ((CARD.has(action) && !cardsOn) || off.has(action)) out[action] = null;
    else out[action] = action in saved ? (saved[action] as string | null) : DEFAULT_KEYS[action];
  }
  return out;
}

// Aliases folded and the names sorted, a double press kept as it is.
function canonical(combo: string): string {
  const names = parts(combo, true).map((n) => ALIASES[n] ?? n);
  return (names.length === 2 && names[0] === names[1] ? names : names.sort()).join("+");
}

/** The actions whose combinations are the same press, in groups of two or more. */
export function collisions(
  bindings: Readonly<Record<string, string | null>>,
  keyboard = false,
): string[][] {
  const seen = new Map<string, string[]>();
  for (const action of ACTIONS) {
    const value = bindings[action];
    if (!value) continue;
    const key = keyboard ? String(value).trim() : canonical(String(value));
    if (key) seen.set(key, [...(seen.get(key) ?? []), action]);
  }
  return [...seen.values()].filter((group) => group.length > 1);
}

/** A button's name with the aliases folded. */
export const buttonName = (name: string) => ALIASES[name.toUpperCase()] ?? name.toUpperCase();

/** The combination's parts, aliases folded, for matching. */
export function buttonParts(combo: string): string[] {
  return parts(combo, true).map((n) => ALIASES[n] ?? n);
}

export function keyParts(combo: string): string[] {
  return parts(combo, false);
}
