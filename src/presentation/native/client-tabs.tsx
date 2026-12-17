// The Tab sections port an edition binds over the client's own Quick Access tabs: the keeping of
// the plugin's sections, and what each anchor draws. Each section sits under a title in the look of
// the client's group headings, with the plugin's name beside it, in a guard of its own.
import { Component, type CSSProperties, type ReactNode } from "react";
import {
  type ClientTabSections,
  endedBy,
  type Kept,
  sectionKeeping,
  tabAnswers,
  THROWN,
} from "../../native/client-tabs";
import type { Logger, QamSection, TabSectionsPort } from "../../ports";

export type { ClientTabSections } from "../../native/client-tabs";

// A name that does not fit beside the label goes under it, so the label keeps its line.
const TITLE: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  columnGap: 8,
  rowGap: 2,
  padding: "12px 16px 6px",
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "rgba(255, 255, 255, 0.8)",
};
const OWNER: CSSProperties = {
  whiteSpace: "nowrap",
  fontWeight: 400,
  letterSpacing: "normal",
  textTransform: "none",
  color: "rgba(255, 255, 255, 0.5)",
};

interface GuardProps {
  readonly failed: () => void;
  readonly children: ReactNode;
}

// A section that throws leaves its tab alone, title included.
class SectionGuard extends Component<GuardProps, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch() {
    this.props.failed();
  }

  render() {
    return this.state.broken ? null : this.props.children;
  }
}

function Content({ draw }: { draw: () => unknown }) {
  return draw() as ReactNode;
}

const contentOf = (content: unknown): ReactNode =>
  typeof content === "function" ? (
    <Content draw={content as () => unknown} />
  ) : (
    (content as ReactNode)
  );

// A section titled with the plugin's own name draws it once.
function Section({ kept, owner }: { kept: Kept; owner: string }) {
  const { label } = kept.section;
  return (
    <section aria-label={label}>
      <div style={TITLE}>
        <span>{label}</span>
        {label === owner ? null : <span style={OWNER}>{owner}</span>}
      </div>
      {contentOf(kept.content)}
    </section>
  );
}

export interface ClientTabsOptions {
  /** The plugin's name, drawn beside each section's title. */
  readonly owner: string;
  readonly log?: Logger;
}

const placeOf = (kept: Kept) => `${kept.section.tab}/${kept.section.anchor}`;

function groupsOf(ready: readonly Kept[]): Map<string, Kept[]> {
  const groups = new Map<string, Kept[]>();
  for (const kept of ready) groups.set(placeOf(kept), [...(groups.get(placeOf(kept)) ?? []), kept]);
  return groups;
}

/** The port over the client's tabs; nothing is asked of the client before the port's first use.
 *  `stop` ends every section without a status. */
export function tabSectionsOver(client: ClientTabSections, o: ClientTabsOptions) {
  const warn = (what: string, error: unknown) => o.log?.warn(what, { error: String(error) });
  const answers = tabAnswers(client, warn);
  const sections = sectionKeeping(warn);
  const drawn = new Map<string, Pick<QamSection, "tab" | "anchor">>();
  const stops: (() => void)[] = [];
  let stopped = false;

  const offered = (kept: Kept) =>
    answers.current(kept.section.tab).anchors.includes(kept.section.anchor);
  const why = (kept: Kept) =>
    endedBy(answers.current(kept.section.tab).reasons[kept.section.anchor]);

  // An anchor that stops being offered ends its sections before the listeners hear of it.
  function refresh() {
    const changed = answers.refresh();
    if (changed.length === 0) return;
    sections.endWhere((kept) => !offered(kept), why);
    answers.tell(changed);
  }

  function failed(kept: Kept) {
    o.log?.warn("a section in the client's tab threw", { id: kept.section.id });
    sections.end(kept, THROWN);
  }

  function drawAt(place: string, group: readonly Kept[]) {
    const [first] = group;
    if (!first) return;
    const { tab, anchor } = first.section;
    const node = group.map((kept) => (
      <SectionGuard key={kept.serial} failed={() => failed(kept)}>
        <Section kept={kept} owner={o.owner} />
      </SectionGuard>
    ));
    client.draw(tab, anchor, node);
    drawn.set(place, { tab, anchor });
  }

  // An anchor left with no section is taken away.
  function clearOthers(groups: Map<string, Kept[]>) {
    const gone = Array.from(drawn).filter(([place]) => !groups.has(place));
    for (const [place, at] of gone) {
      client.draw(at.tab, at.anchor, null);
      drawn.delete(place);
    }
  }

  function redraw() {
    const groups = groupsOf(sections.ready());
    for (const [place, group] of groups) drawAt(place, group);
    clearOthers(groups);
  }

  function begin() {
    if (stopped || stops.length > 0) return;
    stops.push(client.subscribe(refresh), sections.subscribe(redraw));
    refresh();
  }

  const port: TabSectionsPort = {
    anchors(tab) {
      begin();
      return answers.current(tab);
    },
    onChange(listener) {
      begin();
      return answers.subscribe(listener);
    },
    add(section) {
      begin();
      return sections.add(section, answers.current(section.tab));
    },
  };

  return {
    port,
    stop() {
      stopped = true;
      sections.stop();
      for (const stop of stops.splice(0)) stop();
      answers.clear();
    },
  };
}
