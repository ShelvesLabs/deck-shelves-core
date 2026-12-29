// The dialog that makes a Steam collection from a shelf: its kind where the shelf has a dynamic
// one, its name, which games go in and which stay out, then one press that asks Steam.
import {
  ShBanner,
  ShModal,
  ShRow,
  ShSegmented,
  type ShSegmentedOption,
  ShStatusLine,
  ShTextBlock,
} from "@shelveslabs/ui";
import { useState } from "react";
import type { SteamCollections } from "../../steam-collections/collections";
import { type CopyPlan, copyPlan, freeName, nameTaken } from "../../steam-collections/copy";
import { type Translation, translate } from "../../steam-collections/dynamic";
import type { CopyScope } from "../../steam-collections/links";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import {
  counted,
  DialogActions,
  Facts,
  NameField,
  type Press,
  Problem,
  ScopeRow,
  usePress,
} from "./parts";
import { appsOf, type EditedShelf, listsOf, useFound, useLibrary } from "./use";
import { staticOnlyText } from "./words";

type Kind = "static" | "dynamic";

interface Opened {
  readonly shelf: EditedShelf;
  readonly feature: SteamCollections;
  close(): void;
  /** Called once the collection is made and linked. */
  onDone(): void;
}

/** Opens the dialog; nothing reaches Steam before its main button. */
export function openCreateDialog(screen: Screen, opened: Omit<Opened, "close">): void {
  screen.open((close) => <CreateDialog {...opened} close={close} />);
}

function useName(title: string, names: readonly string[]) {
  const [first] = useState(() => freeName(title, names));
  const [name, setName] = useState(first);
  const taken = nameTaken(name, names);
  const numbered = name === first && first !== title;
  return { name, setName, taken, numbered, sendable: name.trim() !== "" && !taken };
}

function nameNote(t: Translate, title: string, name: ReturnType<typeof useName>) {
  if (name.taken) return t("steam_collection_name_taken", { name: name.name.trim() });
  return name.numbered ? t("steam_collection_name_numbered", { title }) : undefined;
}

function KindRow(p: { kind: Kind; onChange: (kind: Kind) => void }) {
  const t = useTexts();
  const options: ShSegmentedOption<Kind>[] = [
    { value: "static", label: t("steam_collection_kind_static") },
    { value: "dynamic", label: t("steam_collection_kind_dynamic") },
  ];
  return (
    <ShRow
      label={t("steam_collection_kind")}
      control={
        <ShSegmented<Kind>
          ariaLabel={t("steam_collection_kind")}
          options={options}
          value={p.kind}
          onChange={p.onChange}
        />
      }
    />
  );
}

// The kind where the shelf has a dynamic collection of the same games; where it has none, why
// in one sentence; nothing where the place makes no dynamic one.
function KindChoice(p: { found: Translation | undefined; kind: Kind; onChange(kind: Kind): void }) {
  const t = useTexts();
  if (!p.found) return null;
  if (p.found.ok) return <KindRow kind={p.kind} onChange={p.onChange} />;
  return <ShBanner state="info" title={staticOnlyText(t, p.found)} />;
}

// What the copy says before the press; a line with nothing to say is left out.
function copyNotes(t: Translate, plan: CopyPlan, mayMiss: boolean): string | undefined {
  const notes = [
    plan.send.length === 0 && t("steam_collection_no_games"),
    plan.more && t("steam_collection_limit_more"),
    mayMiss && t("steam_collection_may_miss"),
  ].filter((note) => note !== false);
  return notes.length > 0 ? notes.join(" ") : undefined;
}

function CopyFacts({ plan, mayMiss }: { plan: CopyPlan | undefined; mayMiss: boolean }) {
  const t = useTexts();
  if (!plan) return <ShStatusLine state="off" label={t("loading")} />;
  return (
    <Facts
      facts={[
        { label: t("steam_collection_go_in"), value: plan.send.length },
        counted(t("steam_collection_out_library"), plan.outside),
        counted(t("steam_collection_out_limit"), plan.pastLimit),
        counted(t("steam_collection_out_shown"), plan.notShown),
        counted(
          t("steam_collection_non_steam"),
          plan.nonSteam,
          t("steam_collection_non_steam_note"),
        ),
      ]}
      footer={copyNotes(t, plan, mayMiss)}
    />
  );
}

// The draft as a dynamic collection, read where the place makes them now.
function useTranslation(p: Opened): Translation | undefined {
  const { facade } = useScreen();
  const doc = useReading(facade.document) as Record<string, unknown> | undefined;
  const [made] = useState(() => p.feature.makesDynamic());
  if (!made) return undefined;
  const dedupeAll = doc?.globalDedupeByName === true;
  return translate(p.shelf.saved, { smart: p.shelf.smart, dedupeAll });
}

function useCopy(shelf: EditedShelf, scope: CopyScope) {
  const { library } = useScreen().facade.ports;
  const apps = useLibrary(library, appsOf);
  const found = useFound(shelf);
  return { plan: found && copyPlan(found, shelf.row, scope, apps), mayMiss: found?.mayMiss };
}

function created(screen: Screen, left: number) {
  const t = screen.texts.current();
  const text = left > 0 ? t("steam_collection_created_left", { n: left }) : undefined;
  toast(screen, "success", text ?? t("steam_collection_created"), "shelves");
}

interface Sending {
  readonly ready: boolean;
  send(name: string): void;
}

function staticSending(p: Opened, press: Press, plan: CopyPlan | undefined, scope: CopyScope) {
  const games = plan?.send ?? [];
  const send = (name: string) =>
    press.ask(() => p.feature.create(p.shelf.id, name, { games, scope }), name);
  return { ready: games.length > 0, send };
}

function dynamicSending(p: Opened, press: Press, found: Translation | undefined): Sending {
  if (!found?.ok) return { ready: false, send: () => {} };
  const { filter } = found;
  const send = (name: string) =>
    press.ask(() => p.feature.createDynamic(p.shelf.id, name, filter), name);
  return { ready: true, send };
}

function StaticBody(p: {
  copy: ReturnType<typeof useCopy>;
  scope: CopyScope;
  onScope(scope: CopyScope): void;
}) {
  return (
    <>
      <ScopeRow scope={p.scope} onChange={p.onScope} />
      <CopyFacts plan={p.copy.plan} mayMiss={p.copy.mayMiss === true} />
    </>
  );
}

function CreateDialog(p: Opened) {
  const screen = useScreen();
  const t = useTexts();
  const names = useLibrary(screen.facade.ports.library, listsOf).collections.map((c) => c.name);
  const name = useName(p.shelf.title, names);
  const [kind, setKind] = useState<Kind>("static");
  const [scope, setScope] = useState<CopyScope>("all");
  const translation = useTranslation(p);
  const copy = useCopy(p.shelf, scope);
  const press = usePress((outcome) => {
    p.close();
    created(screen, outcome.left);
    p.onDone();
  });
  const sending =
    kind === "static"
      ? staticSending(p, press, copy.plan, scope)
      : dynamicSending(p, press, translation);
  const ready = sending.ready && name.sendable;
  const confirm = () => ready && sending.send(name.name.trim());
  const cancel = () => press.busy || p.close();
  const label = t("steam_collection_create_confirm");
  return (
    <ShModal
      title={t("steam_collection_create_title")}
      onCancel={cancel}
      onConfirm={confirm}
      confirmHint={label}
      closeModal={cancel}
      actions={
        <DialogActions
          confirm={label}
          ready={ready}
          press={press}
          onConfirm={confirm}
          onCancel={cancel}
        />
      }
    >
      <Problem text={press.problem} />
      <KindChoice found={translation} kind={kind} onChange={setKind} />
      <NameField name={name.name} note={nameNote(t, p.shelf.title, name)} onChange={name.setName} />
      {kind === "static" ? (
        <StaticBody copy={copy} scope={scope} onScope={setScope} />
      ) : (
        <ShTextBlock>{t("steam_collection_dynamic_note")}</ShTextBlock>
      )}
      <ShTextBlock>{t("steam_collection_account_note")}</ShTextBlock>
    </ShModal>
  );
}
