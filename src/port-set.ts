// The ports an edition fills, in one place: each port's members and which of them a binding may
// leave out. A port or member left unfilled is unavailable, and the features that need it stay off.

/** Raised in its major when a member goes or narrows, in its minor when an optional one arrives. */
export const PORTS_VERSION = "2.7.0";

interface PortRule {
  /** Every port but Lifecycle and Environment is optional. */
  readonly required?: true;
  readonly members: readonly string[];
  /** The members a binding may leave out. */
  readonly optional?: readonly string[];
}

export const PORTS = {
  lifecycle: {
    required: true,
    members: ["activationId", "safeMode", "newSession"],
    optional: ["safeMode", "newSession"],
  },
  ui: { members: ["components", "react", "root", "portal"], optional: ["root", "portal"] },
  quickAccess: { members: ["panel", "subscribeShown", "mark"], optional: ["mark"] },
  tabSections: { members: ["anchors", "onChange", "add"] },
  pages: { members: ["register", "open", "back"] },
  notifications: { members: ["toast", "log"] },
  backend: { members: ["call", "on"], optional: ["on"] },
  storage: { members: ["read", "write", "remove"] },
  library: {
    members: [
      "loaded",
      "apps",
      "collections",
      "tabs",
      "subscribe",
      "openApp",
      "openSource",
      "friends",
      "friendsIn",
      "fieldsInUse",
      "art",
      "descriptions",
      "quickAction",
      "folders",
      "featureNames",
      "recent",
      "screenshots",
      "screenshotsAllowed",
      "openStore",
    ],
    optional: [
      "openApp",
      "openSource",
      "friends",
      "friendsIn",
      "fieldsInUse",
      "art",
      "descriptions",
      "quickAction",
      "folders",
      "featureNames",
      "recent",
      "screenshots",
      "screenshotsAllowed",
      "openStore",
    ],
  },
  appEvents: { members: ["subscribe"] },
  home: {
    members: [
      "mount",
      "mountTop",
      "hideNative",
      "overlay",
      "subscribeRebuilt",
      "cardAppearance",
      "recentsRow",
    ],
    optional: [
      "mountTop",
      "hideNative",
      "overlay",
      "subscribeRebuilt",
      "cardAppearance",
      "recentsRow",
    ],
  },
  recents: { members: ["claim", "holder", "provide", "statuses", "requestRender"] },
  appMenu: { members: ["entries", "openForCard"], optional: ["entries", "openForCard"] },
  navigation: {
    members: ["focusRow", "focusApp", "restore", "closeMenus", "focusRecents", "menusOpen"],
    optional: ["focusRecents", "menusOpen"],
  },
  input: { members: ["subscribe", "keyboard"], optional: ["keyboard"] },
  sidecar: { members: ["tabs", "open", "close", "subscribeOpen"], optional: ["open", "close"] },
  filePicker: { members: ["pickFile", "pickFolder"] },
  clientSettings: {
    members: ["readIdle", "writeIdle", "screensaverShown"],
    optional: ["screensaverShown"],
  },
  roamingStorage: { members: ["read", "write", "ceiling"], optional: ["ceiling"] },
  account: { members: ["current", "subscribe"] },
  earlierRecords: { members: ["read"] },
  network: { members: ["request", "wishlist", "country"], optional: ["wishlist", "country"] },
  hostPage: { members: ["open", "openAddress", "pages"], optional: ["openAddress", "pages"] },
  coexistence: { members: ["publish", "others", "subscribe"] },
  images: { members: ["peek", "ask", "keep", "warm", "expire", "clear", "measure", "end"] },
  environment: {
    required: true,
    members: [
      "label",
      "version",
      "system",
      "locale",
      "clock",
      "timers",
      "device",
      "digest",
      "random",
      "randomBytes",
    ],
    optional: ["label", "version", "system", "locale", "device", "digest", "random", "randomBytes"],
  },
} as const satisfies Record<string, PortRule>;

export type PortName = keyof typeof PORTS;

/** Whatever an edition passes, port by port; a port it leaves out is unavailable. */
export type PortBindings = Partial<Record<PortName, object>>;

/** The ports and members an edition left unfilled, as `port` or `port.member`. */
export function unavailable(bindings: PortBindings): string[] {
  const missing: string[] = [];
  for (const [name, rule] of Object.entries(PORTS) as [PortName, PortRule][]) {
    const port = bindings[name] as Record<string, unknown> | undefined;
    if (!port) {
      missing.push(name);
      continue;
    }
    for (const member of rule.members)
      if (port[member] === undefined) missing.push(`${name}.${member}`);
  }
  return missing;
}

/** Whether a binding left out a member it must fill, or a required port. */
export function incomplete(bindings: PortBindings): string[] {
  return unavailable(bindings).filter((entry) => {
    const [name, member] = entry.split(".") as [PortName, string | undefined];
    const rule: PortRule = PORTS[name];
    if (!member) return rule.required === true;
    return !rule.optional?.includes(member);
  });
}
