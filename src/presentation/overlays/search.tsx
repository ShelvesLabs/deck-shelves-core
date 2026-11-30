// The search's field over the Home: one input in the middle of the screen, as wide as the query,
// that runs the query two seconds after the last change, or on Enter alone.
import { type ShPress, ShFocusable, ShTextField } from "@shelveshub/ui";
import { useEffect, useRef, useState } from "react";
import { keyEdit } from "../../home/search";
import type { EnvironmentPort, OnScreenKeyboard } from "../../ports";
import { useTexts } from "../screen";

export const MIN_CHARS = 3;
// The pause after typing, then the wait before the focus moves: the query runs after both.
const RUN_AFTER_MS = 1200 + 800;
const FOCUS_TRIES = 8;
const FOCUS_EVERY_MS = 120;
const CLOSERS = new Set(["CANCEL", "BUMPER_LEFT", "BUMPER_RIGHT"]);

export interface SearchFieldProps {
  /** The query the last search left, kept for a short while. */
  readonly first: string;
  /** Only Enter runs the query. */
  readonly onEnter: boolean;
  /** Asks for the on-screen keyboard by the field too. */
  readonly keyboardOn: boolean;
  readonly keyboard?: OnScreenKeyboard;
  readonly timers: EnvironmentPort["timers"];
  changed(query: string): void;
  run(query: string): void;
  close(): void;
}

export function SearchField(p: SearchFieldProps) {
  const t = useTexts();
  const [query, setQuery] = useState(p.first);
  const host = useRef<HTMLElement>(null);
  const latest = useRef({ query, p });
  latest.current = { query, p };
  const set = (value: string) => {
    setQuery(value);
    p.changed(value);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: waits again only when the query moves
  useEffect(() => {
    if (p.onEnter || query.trim().length < MIN_CHARS) return;
    return p.timers.set(RUN_AFTER_MS, () => latest.current.p.run(query));
  }, [query, p.onEnter]);

  // The client can take the focus back just after the field opens, so it asks again for a second.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, while the field is open
  useEffect(() => {
    const input = host.current?.querySelector("input");
    if (!input) return;
    let tries = 0;
    let stopTry: (() => void) | undefined;
    const attempt = () => {
      const first = tries === 0;
      try {
        input.focus();
        if (first && input.value) input.select();
      } catch {
        // A detached input takes no focus.
      }
      if (first && p.keyboardOn) p.keyboard?.show(input);
      if (++tries < FOCUS_TRIES) stopTry = p.timers.set(FOCUS_EVERY_MS, attempt);
    };
    attempt();
    const reclaim = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && host.current?.contains(next)) return;
      input.focus({ preventScroll: true });
    };
    input.addEventListener("focusout", reclaim);
    const give = p.keyboard?.take?.((key) => {
      const { query: now, p: props } = latest.current;
      if (key === "Enter") {
        if (props.onEnter) props.run(now);
        return;
      }
      const end = now.length;
      const edit = keyEdit(now, input.selectionStart ?? end, input.selectionEnd ?? end, key);
      if (!edit) return;
      set(edit.value);
      props.timers.set(0, () => input.setSelectionRange(edit.caret, edit.caret));
    });
    return () => {
      stopTry?.();
      give?.();
      input.removeEventListener("focusout", reclaim);
      input.blur();
    };
  }, []);

  const chars = Math.max(8, Math.min(40, query.length + 3));
  return (
    <div className="ds-search">
      <ShFocusable
        elementRef={host}
        className="ds-search-pill"
        style={{ width: `${chars}ch` }}
        onPress={(press: ShPress) => {
          if (!CLOSERS.has(press.button)) return false;
          p.close();
          return true;
        }}
      >
        <ShTextField
          id="ds-search-field"
          inline
          label={t("context_search_toggle")}
          value={query}
          onChange={set}
          onSubmit={(value) => {
            if (p.onEnter) p.run(value);
          }}
        />
      </ShFocusable>
    </div>
  );
}
