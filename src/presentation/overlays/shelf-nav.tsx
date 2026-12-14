// The shelf nav over the Home: the rows on screen in a column at the left, the plugins' entries
// under them, and the focus on the row the user came from.
import type { SideMenuEntry } from "@deck-shelves/api";
import type { ShNavItem } from "@shelveslabs/ui";
import { ShSideNav } from "@shelveslabs/ui/overlays";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { NavRow } from "../../home/shelf-nav";
import type { EnvironmentPort } from "../../ports";
import { useTexts } from "../screen";
import type { Translate } from "../texts";

const IDLE_MS = 30_000;
// A shelf row that keeps the focus this long is picked.
const DWELL_PICK_MS = 3_000;

/** A row listed before the shelves, opening something of the plugin's own. */
export interface NavLead {
  readonly label: string;
  readonly icon: ReactNode;
  open(): void;
}

const LEAD = "lead";
const EMPTY = "empty";
const ENTRY = "entry:";

export interface ShelfNavProps {
  readonly rows: readonly NavRow[];
  readonly lead?: NavLead;
  /** The row the menu opened on. */
  readonly current?: string;
  readonly entries: Promise<readonly SideMenuEntry[]>;
  readonly timers: EnvironmentPort["timers"];
  pick(rowId: string): void;
  run(entry: SideMenuEntry): void;
  close(): void;
}

// The lead, the shelves (or the line that says there is none) and the plugins' entries.
function itemsOf(p: ShelfNavProps, entries: readonly SideMenuEntry[], t: Translate): ShNavItem[] {
  const lead = p.lead ? [{ id: LEAD, label: p.lead.label, icon: p.lead.icon, group: "lead" }] : [];
  const rows = p.rows.length
    ? p.rows.map((row) => ({ id: row.id, label: row.title, group: "rows" }))
    : [{ id: EMPTY, label: t("sidenav_no_shelves"), group: "rows", disabled: true }];
  const plugins = entries.map((entry) => ({
    id: `${ENTRY}${entry.id}`,
    label: entry.label,
    icon: entry.icon as ReactNode,
    group: "plugins",
    disabled: entry.disabled,
  }));
  return [...lead, ...rows, ...plugins];
}

export function ShelfNav(p: ShelfNavProps) {
  const t = useTexts();
  const [entries, setEntries] = useState<readonly SideMenuEntry[]>([]);
  const idle = useRef<() => void>(undefined);
  const dwell = useRef<() => void>(undefined);
  const keepAwake = () => {
    idle.current?.();
    idle.current = p.timers.set(IDLE_MS, () => p.close());
  };
  const shelf = (id: string) => p.rows.some((row) => row.id === id);

  useEffect(() => {
    let alive = true;
    void p.entries.then((list) => {
      if (alive) setEntries(list);
    });
    keepAwake();
    return () => {
      alive = false;
      idle.current?.();
      dwell.current?.();
    };
  }, []);

  const openEntry = (id: string) => {
    const entry = entries.find((e) => `${ENTRY}${e.id}` === id);
    if (entry) p.run(entry);
  };
  const pick = (id: string) => {
    if (id === LEAD) return p.lead?.open();
    if (shelf(id)) return p.pick(id);
    openEntry(id);
  };
  const stopDwell = () => {
    dwell.current?.();
    dwell.current = undefined;
  };
  const dwellOn = (id: string) => {
    stopDwell();
    if (shelf(id)) dwell.current = p.timers.set(DWELL_PICK_MS, () => p.pick(id));
  };

  return (
    <ShSideNav
      className="ds-sidenav"
      label={t("side_nav_toggle")}
      items={itemsOf(p, entries, t)}
      headings={{ plugins: t("sidenav_plugins") }}
      current={p.current}
      opensOn={p.current ?? p.rows[0]?.id}
      onPick={pick}
      onClose={p.close}
      onActivity={keepAwake}
      onItemFocus={dwellOn}
      onItemBlur={stopDwell}
    />
  );
}
