// The search's field over the Home, on the library's search over a screen: it searches on Enter,
// and two seconds after the last change unless only Enter searches. The native look is the
// piece as it is; the clean one is a pill as wide as the query.
import { ShOverlaySearch } from "@shelveslabs/ui/overlays";
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { keyEdit, type SearchLook } from "../../home/search";
import type { EnvironmentPort, OnScreenKeyboard } from "../../ports";
import { useTexts } from "../screen";

export const MIN_CHARS = 3;
// The pause after typing, then the wait before the focus moves: the query runs after both.
const RUN_AFTER_MS = 1200 + 800;
const CLOSERS = ["BUMPER_LEFT", "BUMPER_RIGHT"] as const;

export interface SearchFieldProps {
  /** The query the last search left, kept for a short while. */
  readonly first: string;
  /** Only Enter runs the query. */
  readonly onEnter: boolean;
  /** The library's field drawn as the client's, or the plain one. */
  readonly look: SearchLook;
  /** Asks for the on-screen keyboard by the field too. */
  readonly keyboardOn: boolean;
  readonly keyboard?: OnScreenKeyboard;
  readonly timers: EnvironmentPort["timers"];
  changed(query: string): void;
  run(query: string): void;
  close(): void;
}

interface Field {
  query: string;
  p: SearchFieldProps;
  set(value: string): void;
  submit(query: string): void;
}

// The client can take the focus off the field while the search is open; it goes back at once.
function keepFocus(input: HTMLInputElement): () => void {
  const reclaim = (e: FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && input.closest(".sh-overlay-search")?.contains(next)) return;
    input.focus({ preventScroll: true });
  };
  input.addEventListener("focusout", reclaim);
  return () => input.removeEventListener("focusout", reclaim);
}

// The on-screen keyboard's keys, typed at the caret.
function typeKey(input: HTMLInputElement, field: Field, key: string) {
  if (key === "Enter") return field.submit(field.query);
  const end = field.query.length;
  const edit = keyEdit(field.query, input.selectionStart ?? end, input.selectionEnd ?? end, key);
  if (!edit) return;
  field.set(edit.value);
  field.p.timers.set(0, () => input.setSelectionRange(edit.caret, edit.caret));
}

function opened(input: HTMLInputElement, latest: RefObject<Field>): () => void {
  const { p } = latest.current;
  // A query given back goes on where it stopped: the caret after its last character.
  input.setSelectionRange(input.value.length, input.value.length);
  if (p.keyboardOn) p.keyboard?.show(input);
  const release = keepFocus(input);
  const give = p.keyboard?.take?.((key) => typeKey(input, latest.current, key));
  return () => {
    give?.();
    release();
    input.blur();
  };
}

export function SearchField(p: SearchFieldProps) {
  const t = useTexts();
  const [query, setQuery] = useState(p.first);
  const pending = useRef<() => void>(undefined);
  const set = (value: string) => {
    setQuery(value);
    p.changed(value);
  };
  const submit = (text: string) => {
    pending.current?.();
    p.run(text);
  };
  const latest = useRef<Field>({ query, p, set, submit });
  latest.current = { query, p, set, submit };

  // The delay is on the plugin's clock rather than the piece's, as the rest of the Home is.
  useEffect(() => {
    if (p.onEnter || query.trim().length < MIN_CHARS) return;
    pending.current = p.timers.set(RUN_AFTER_MS, () => latest.current.p.run(query));
    return pending.current;
  }, [query, p.onEnter]);

  const placeholder = t("search_home_placeholder");
  // The empty pill is as wide as its placeholder.
  const shown = query || placeholder;
  const width = { "--ds-search-ch": `${Math.max(8, Math.min(40, shown.length + 3))}ch` };
  return (
    <div className="ds-search-width" style={width as CSSProperties}>
      <ShOverlaySearch
        className={p.look === "clean" ? "ds-search-overlay ds-search-pill" : "ds-search-overlay"}
        label={t("context_search_toggle")}
        placeholder={placeholder}
        value={query}
        onChange={set}
        onSearch={submit}
        minLength={MIN_CHARS}
        closeOn={CLOSERS}
        onClose={p.close}
        onOpen={(input) => opened(input, latest)}
      />
    </div>
  );
}
