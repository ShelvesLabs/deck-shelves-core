// The pieces the Steam collection area and its dialogs share: a list of facts, a dialog's two
// buttons and the press that asks Steam once.
import {
  ShBanner,
  ShButton,
  ShButtonSet,
  ShKeyValue,
  type ShKeyValueItem,
  ShRow,
  ShSegmented,
  type ShSegmentedOption,
  ShTextField,
} from "@shelveslabs/ui";
import { type ReactNode, useId, useState } from "react";
import type { ChangeOutcome } from "../../steam-collections/collections";
import type { CopyScope } from "../../steam-collections/links";
import { useTexts } from "../screen";
import { type Refused, refusalText } from "./words";

export interface Fact {
  readonly label: string;
  readonly value: ReactNode;
  readonly note?: string;
}

/** Facts as names and values; one left undefined is not drawn. */
export function Facts(p: { facts: readonly (Fact | undefined)[]; footer?: ReactNode }) {
  const items: ShKeyValueItem[] = p.facts
    .filter((fact): fact is Fact => fact !== undefined)
    .map((fact) => ({ ...fact, key: fact.label, mono: false }));
  return <ShKeyValue items={items} footer={p.footer} />;
}

/** A count as a fact, left out at zero. */
export const counted = (label: string, count: number, note?: string): Fact | undefined =>
  count > 0 ? { label, value: count, note } : undefined;

export interface Press {
  /** A change is on its way: the buttons are busy and B closes nothing. */
  readonly busy: boolean;
  /** What Steam refused, in the user's words. */
  readonly problem?: string;
  /** Asks once; a press before the answer asks nothing. */
  ask(change: () => Promise<ChangeOutcome>, name?: string): void;
}

/** One change at a time: the outcome goes to `done`, a refusal stays in the dialog as text. */
export function usePress(done: (outcome: Extract<ChangeOutcome, { ok: true }>) => void): Press {
  const t = useTexts();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const settle = (outcome: ChangeOutcome, name?: string) => {
    setBusy(false);
    if (outcome.ok) done(outcome);
    else setProblem(refusalText(t, outcome as Refused, name));
  };
  return {
    busy,
    problem,
    ask(change, name) {
      if (busy) return;
      setBusy(true);
      setProblem(undefined);
      void change().then((outcome) => settle(outcome, name));
    },
  };
}

export function Problem({ text }: { text: string | undefined }) {
  return text ? <ShBanner state="danger" title={text} /> : null;
}

/** The main button, off until the dialog has what it sends, and Cancel. */
export function DialogActions(p: {
  confirm: string;
  ready: boolean;
  press: Press;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTexts();
  return (
    <ShButtonSet fill>
      <ShButton
        shape="wide"
        variant="primary"
        disabled={!p.ready}
        busy={p.press.busy ? p.confirm : undefined}
        onActivate={p.onConfirm}
      >
        {p.confirm}
      </ShButton>
      <ShButton shape="wide" disabled={p.press.busy} onActivate={p.onCancel}>
        {t("cancel")}
      </ShButton>
    </ShButtonSet>
  );
}

/** Which games a static copy takes. */
export function ScopeRow(p: { scope: CopyScope; onChange: (scope: CopyScope) => void }) {
  const t = useTexts();
  const options: ShSegmentedOption<CopyScope>[] = [
    { value: "all", label: t("steam_collection_scope_all") },
    { value: "shown", label: t("steam_collection_scope_shown") },
  ];
  return (
    <ShRow
      label={t("steam_collection_games")}
      control={
        <ShSegmented<CopyScope>
          ariaLabel={t("steam_collection_games")}
          options={options}
          value={p.scope}
          onChange={p.onChange}
        />
      }
    />
  );
}

/** The collection's name, with what is wrong with it or how it came to be under the field. */
export function NameField(p: { name: string; note?: string; onChange: (name: string) => void }) {
  const t = useTexts();
  const id = useId();
  return (
    <ShTextField
      id={id}
      label={t("steam_collection_field_name")}
      description={p.note}
      value={p.name}
      onChange={p.onChange}
    />
  );
}
