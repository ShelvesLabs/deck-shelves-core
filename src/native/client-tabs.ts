// A Tab sections port kept over what the client offers in its own Quick Access tabs: each tab's
// answer read from the client's offers, and the plugin's live sections in the order added with
// their handles and the status that ends each.
import {
  QAM_SECTION_ANCHORS,
  QAM_TABS,
  type QamAnchorReason,
  type QamAnchors,
  type QamSection,
  type QamSectionAnchor,
  type QamSectionHandle,
  type QamSectionStatus,
  type QamTab,
} from "../ports";

/** The client's side of the sections in its own Quick Access tabs, as an edition reads it. */
export interface ClientTabSections {
  /** Whether the anchor takes a section now, or why not. */
  offer(tab: QamTab, anchor: QamSectionAnchor): true | QamAnchorReason;
  /** Hears when an answer may have changed. */
  subscribe(listener: () => void): () => void;
  /** Draws the node at the anchor while its tab shows; null takes it away. */
  draw(tab: QamTab, anchor: QamSectionAnchor, node: unknown): void;
}

const MAX_SECTIONS = 4;
const MAX_ID = 64;
const MAX_LABEL = 60;

export const THROWN: QamSectionStatus = {
  kind: "failed",
  failure: "thrown",
  detail: "The plugin's Quick Access section threw an error while it was drawn.",
};
const NOT_FOUND: QamSectionStatus = {
  kind: "failed",
  failure: "not-found",
  detail: "The place of this section was not found in the Quick Access tab.",
};
const UNAVAILABLE: QamSectionStatus = { kind: "unavailable" };

export interface Kept {
  readonly section: QamSection;
  /** Tells apart two sections added with one id. */
  readonly serial: number;
  content: unknown;
  ready: boolean;
  live: boolean;
}

type Reasons = Partial<Record<QamSectionAnchor, QamAnchorReason>>;
type Listener = (tab: QamTab, answer: QamAnchors) => void;

const NO_ANCHORS: QamAnchors = Object.freeze({ anchors: [], reasons: {} });

const codePoints = (text: string) => Array.from(text).length;
const isText = (value: unknown, most: number): value is string =>
  typeof value === "string" && value.trim() !== "" && codePoints(value.trim()) <= most;
const optional = (value: unknown, type: string) => value === undefined || typeof value === type;

// The first fault of a section, in the contract's order.
const FAULTS: readonly [(s: QamSection) => boolean, string][] = [
  [(s) => isText(s.id, MAX_ID) && codePoints(s.id) <= MAX_ID, "an id of 1 to 64 code points"],
  [(s) => QAM_SECTION_ANCHORS[s.tab]?.includes(s.anchor) === true, "a tab and one of its anchors"],
  [(s) => isText(s.label, MAX_LABEL), "a label of 1 to 60 code points"],
  [(s) => s.content !== undefined && s.content !== null, "content"],
  [(s) => optional(s.ready, "boolean"), "a ready flag that is a boolean"],
  [(s) => optional(s.onStatus, "function"), "a status callback that is a function"],
];

const refused = (fault: string) => new Error(`ui.qam.sections: the section needs ${fault}`);

function faultOf(section: QamSection, answer: QamAnchors): Error | undefined {
  const fault = FAULTS.find(([holds]) => !holds(section));
  if (fault) return refused(fault[1]);
  if (answer.anchors.includes(section.anchor)) return undefined;
  const reason = answer.reasons[section.anchor] ?? "unsupported";
  return new Error(`ui.qam.sections: ${section.tab} ${section.anchor} is not offered (${reason})`);
}

function answerOf(client: ClientTabSections, tab: QamTab): QamAnchors {
  const anchors: QamSectionAnchor[] = [];
  const reasons: Reasons = {};
  for (const anchor of QAM_SECTION_ANCHORS[tab]) {
    const offer = client.offer(tab, anchor);
    if (offer === true) anchors.push(anchor);
    else reasons[anchor] = offer;
  }
  return { anchors, reasons };
}

const sameAnswer = (a: QamAnchors | undefined, b: QamAnchors) =>
  JSON.stringify(a) === JSON.stringify(b);

export type Warn = (what: string, error: unknown) => void;

/** Each tab's answer, read again from the client when asked, and the listeners told of each tab
 *  whose answer changed. */
export function tabAnswers(client: ClientTabSections, warn: Warn) {
  const answers = new Map<QamTab, QamAnchors>();
  const listeners = new Set<Listener>();

  function tell(tab: QamTab, answer: QamAnchors) {
    for (const listener of Array.from(listeners)) {
      try {
        listener(tab, answer);
      } catch (error) {
        warn("a listener of the tab sections threw", error);
      }
    }
  }

  return {
    current: (tab: QamTab): QamAnchors => answers.get(tab) ?? NO_ANCHORS,
    /** Reads every tab again; answers the tabs whose answer changed. */
    refresh: (): QamTab[] =>
      QAM_TABS.filter((tab) => {
        const answer = answerOf(client, tab);
        if (sameAnswer(answers.get(tab), answer)) return false;
        answers.set(tab, answer);
        return true;
      }),
    tell(tabs: readonly QamTab[]) {
      for (const tab of tabs) tell(tab, answers.get(tab) ?? NO_ANCHORS);
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    clear() {
      listeners.clear();
      answers.clear();
    },
  };
}

/** The status that ends a section whose anchor stopped being offered for `reason`. */
export const endedBy = (reason: QamAnchorReason | undefined): QamSectionStatus =>
  reason === "not-found" ? NOT_FOUND : UNAVAILABLE;

interface Keeping {
  readonly sections: Map<string, Kept>;
  readonly listeners: Set<() => void>;
  readonly warn: Warn;
  serial: number;
}

function changed(k: Keeping): void {
  for (const listener of Array.from(k.listeners)) listener();
}

function told(k: Keeping, kept: Kept, status: QamSectionStatus): void {
  try {
    kept.section.onStatus?.(status);
  } catch (error) {
    k.warn("a section's status callback threw", error);
  }
}

function end(k: Keeping, kept: Kept, status?: QamSectionStatus): void {
  if (!kept.live) return;
  kept.live = false;
  if (k.sections.get(kept.section.id) === kept) k.sections.delete(kept.section.id);
  changed(k);
  if (status) queueMicrotask(() => told(k, kept, status));
}

function update(k: Keeping, kept: Kept, content: unknown): boolean {
  if (!kept.live) return false;
  if (content === undefined || content === null) throw refused("content");
  kept.content = content;
  changed(k);
  return true;
}

function markReady(k: Keeping, kept: Kept): void {
  if (!kept.live || kept.ready) return;
  kept.ready = true;
  changed(k);
}

const handleOf = (k: Keeping, kept: Kept): QamSectionHandle => ({
  update: (content) => update(k, kept, content),
  markReady: () => markReady(k, kept),
  remove: () => end(k, kept),
});

const others = (k: Keeping, id: string) =>
  Array.from(k.sections.keys()).filter((own) => own !== id).length;

function add(k: Keeping, section: QamSection, answer: QamAnchors): QamSectionHandle {
  const fault = faultOf(section, answer);
  if (fault) throw fault;
  if (others(k, section.id) >= MAX_SECTIONS)
    throw new Error("ui.qam.sections: the plugin has 4 live sections");
  k.serial += 1;
  const ready = section.ready ?? true;
  const kept: Kept = { section, serial: k.serial, content: section.content, ready, live: true };
  const old = k.sections.get(section.id);
  k.sections.set(section.id, kept);
  if (old) old.live = false;
  changed(k);
  return handleOf(k, kept);
}

export function sectionKeeping(warn: Warn) {
  const k: Keeping = { sections: new Map(), listeners: new Set(), warn, serial: 0 };
  const all = () => Array.from(k.sections.values());
  return {
    /** Adds the section, in the place of a live one with its id; throws when refused. */
    add: (section: QamSection, answer: QamAnchors) => add(k, section, answer),
    /** The live sections that are ready, in the order added. */
    ready: () => all().filter((kept) => kept.ready),
    end: (kept: Kept, status?: QamSectionStatus) => end(k, kept, status),
    /** Ends each section `which` picks, with the status `why` gives it. */
    endWhere(which: (kept: Kept) => boolean, why: (kept: Kept) => QamSectionStatus) {
      for (const kept of all().filter(which)) end(k, kept, why(kept));
    },
    subscribe(listener: () => void) {
      k.listeners.add(listener);
      return () => void k.listeners.delete(listener);
    },
    stop() {
      for (const kept of all()) end(k, kept);
      k.listeners.clear();
    },
  };
}
