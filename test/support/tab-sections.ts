// A Tab sections port over the client's tabs, every anchor offered unless a test takes it back,
// recording what the core adds, updates and removes.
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
  type TabSectionsPort,
} from "../../src/ports";

type Listener = (tab: QamTab, answer: QamAnchors) => void;

const placeOf = (tab: QamTab, anchor: QamSectionAnchor) => `${tab} ${anchor}`;

function answerOf(tab: QamTab, refused: Map<string, QamAnchorReason>): QamAnchors {
  const own = QAM_SECTION_ANCHORS[tab];
  const reasons: Partial<Record<QamSectionAnchor, QamAnchorReason>> = {};
  for (const anchor of own) {
    const reason = refused.get(placeOf(tab, anchor));
    if (reason) reasons[anchor] = reason;
  }
  return { anchors: own.filter((anchor) => !reasons[anchor]), reasons };
}

// Every anchor refused with the reason, or none without one.
const refusedAll = (reason?: QamAnchorReason) =>
  new Map<string, QamAnchorReason>(
    reason
      ? QAM_TABS.flatMap((tab) => QAM_SECTION_ANCHORS[tab].map((a) => [placeOf(tab, a), reason]))
      : [],
  );

export function fakeTabSections(reason?: QamAnchorReason) {
  const refused = refusedAll(reason);
  const listeners = new Set<Listener>();
  const live = new Map<string, QamSection>();
  const owners = new Map<string, object>();
  const calls: string[] = [];

  function handleOf(section: QamSection, owner: object): QamSectionHandle {
    const ended = () => owners.get(section.id) !== owner;
    return {
      update(content) {
        if (ended()) return false;
        live.set(section.id, { ...section, content });
        calls.push(`update ${section.id}`);
        return true;
      },
      markReady: () => {},
      remove() {
        if (ended()) return;
        owners.delete(section.id);
        live.delete(section.id);
        calls.push(`remove ${section.id}`);
      },
    };
  }

  const port: TabSectionsPort = {
    anchors: (tab) => answerOf(tab, refused),
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    add(section) {
      const why = refused.get(placeOf(section.tab, section.anchor));
      if (why) throw new Error(`${section.tab} ${section.anchor} is not offered: ${why}`);
      const owner = {};
      owners.set(section.id, owner);
      live.set(section.id, section);
      calls.push(`add ${section.id} ${section.tab} ${section.anchor} "${section.label}"`);
      return handleOf(section, owner);
    },
  };

  return {
    port,
    live,
    calls,
    listeners: () => listeners.size,
    /** Offers the anchor again, or takes it back with a reason, and tells the listeners. */
    set(tab: QamTab, anchor: QamSectionAnchor, why?: QamAnchorReason) {
      if (why) refused.set(placeOf(tab, anchor), why);
      else refused.delete(placeOf(tab, anchor));
      for (const listener of [...listeners]) listener(tab, answerOf(tab, refused));
    },
    /** Ends a live section the way the place does, telling its status. */
    end(id: string, status: QamSectionStatus) {
      const section = live.get(id);
      owners.delete(id);
      live.delete(id);
      section?.onStatus?.(status);
    },
  };
}

export type FakeTabSections = ReturnType<typeof fakeTabSections>;
