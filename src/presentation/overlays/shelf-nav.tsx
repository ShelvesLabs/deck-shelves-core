// The shelf nav over the Home: the rows on screen in a column at the left, the plugins' entries
// under them, and the focus on the row the user came from.
import type { SideMenuEntry } from "@deck-shelves/api";
import { focusElement, type ShPress, ShFocusable } from "@shelveshub/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { NavRow } from "../../home/shelf-nav";
import type { EnvironmentPort } from "../../ports";
import { useScreen, useTexts } from "../screen";

// The rows ask for the focus a few times while the client settles the overlay's tree.
const FOCUS_AT_MS = [80, 250, 500];
const IDLE_MS = 30_000;
// A shelf row that keeps the focus this long is picked.
const DWELL_PICK_MS = 3_000;

export interface ShelfNavProps {
  readonly rows: readonly NavRow[];
  /** The row the menu opened on. */
  readonly current?: string;
  readonly entries: Promise<readonly SideMenuEntry[]>;
  readonly timers: EnvironmentPort["timers"];
  pick(rowId: string): void;
  run(entry: SideMenuEntry): void;
  close(): void;
}

function Row({
  label,
  current,
  icon,
  disabled,
  elementRef,
  onActivate,
  onFocus,
  onBlur,
  onPress,
}: {
  label: string;
  current?: boolean;
  icon?: ReactNode;
  disabled?: boolean;
  elementRef?: (el: HTMLElement | null) => void;
  onActivate(): void;
  onFocus?(): void;
  onBlur?(): void;
  onPress(press: ShPress): boolean;
}) {
  return (
    <ShFocusable
      className="ds-sidenav-row"
      data-ds-current={current ? "true" : undefined}
      elementRef={elementRef}
      disabled={disabled}
      onActivate={disabled ? undefined : onActivate}
      onFocus={onFocus}
      onBlur={onBlur}
      onPress={onPress}
    >
      <span className="ds-sidenav-row__content">
        {icon ? <span className="ds-sidenav-row__icon">{icon}</span> : null}
        <span className="ds-sidenav-row__label">{label}</span>
      </span>
    </ShFocusable>
  );
}

export function ShelfNav(p: ShelfNavProps) {
  const { ui } = useScreen();
  const t = useTexts();
  const backdrop = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const [entries, setEntries] = useState<readonly SideMenuEntry[]>([]);
  const idle = useRef<() => void>(undefined);
  const dwell = useRef<() => void>(undefined);
  const keepAwake = () => {
    idle.current?.();
    idle.current = p.timers.set(IDLE_MS, () => p.close());
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the menu opens
  useEffect(() => {
    let alive = true;
    void p.entries.then((list) => {
      if (alive) setEntries(list);
    });
    keepAwake();
    const stops = FOCUS_AT_MS.map((ms) =>
      p.timers.set(ms, () => {
        const el =
          (p.current !== undefined ? rowEls.current.get(p.current) : undefined) ??
          rowEls.current.get(p.rows[0]?.id ?? "");
        if (el) focusElement(ui, el);
      }),
    );
    return () => {
      alive = false;
      for (const stop of stops) stop();
      idle.current?.();
      dwell.current?.();
    };
  }, []);

  // A pointer outside the column closes the menu; B and right do it for the controller.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the listeners stay for the menu's life
  useEffect(() => {
    const el = backdrop.current;
    if (!el) return;
    const outside = (e: MouseEvent) => {
      if (e.target === el) p.close();
    };
    el.addEventListener("click", outside);
    el.addEventListener("mousemove", keepAwake);
    return () => {
      el.removeEventListener("click", outside);
      el.removeEventListener("mousemove", keepAwake);
    };
  }, []);

  // Up from the first row goes to the last one, down from the last to the first, the plugins'
  // entries under the shelves included.
  const ids = [
    ...p.rows.map((r) => r.id),
    ...entries.filter((e) => !e.disabled).map((e) => `entry:${e.id}`),
  ];
  const wrapping = (id: string) => (press: ShPress) => {
    keepAwake();
    if (press.button === "CANCEL" || press.button === "DIR_RIGHT") {
      p.close();
      return true;
    }
    const at = ids.indexOf(id);
    const to =
      press.button === "DIR_UP" && at === 0
        ? ids.length - 1
        : press.button === "DIR_DOWN" && at === ids.length - 1
          ? 0
          : -1;
    const el = to >= 0 ? rowEls.current.get(ids[to] as string) : undefined;
    if (!el) return false;
    focusElement(ui, el);
    return true;
  };
  const kept = (id: string) => (el: HTMLElement | null) => {
    if (el) rowEls.current.set(id, el);
    else rowEls.current.delete(id);
  };

  return (
    <div ref={backdrop} className="ds-sidenav">
      <div className="ds-sidenav__column" role="menu" onFocus={keepAwake}>
        {p.rows.length === 0 ? (
          <div className="ds-sidenav__hint">{t("sidenav_no_shelves")}</div>
        ) : (
          p.rows.map((row) => (
            <Row
              key={row.id}
              label={row.title}
              current={row.id === p.current}
              elementRef={kept(row.id)}
              onActivate={() => p.pick(row.id)}
              onFocus={() => {
                dwell.current?.();
                dwell.current = p.timers.set(DWELL_PICK_MS, () => p.pick(row.id));
              }}
              onBlur={() => {
                dwell.current?.();
                dwell.current = undefined;
              }}
              onPress={wrapping(row.id)}
            />
          ))
        )}
        {entries.length > 0 ? (
          <>
            <div className="ds-sidenav__header">{t("sidenav_plugins")}</div>
            {entries.map((entry) => (
              <Row
                key={entry.id}
                label={entry.label}
                icon={entry.icon as ReactNode}
                disabled={entry.disabled}
                elementRef={kept(`entry:${entry.id}`)}
                onActivate={() => p.run(entry)}
                onPress={wrapping(`entry:${entry.id}`)}
              />
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
