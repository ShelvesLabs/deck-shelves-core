// "Add shelf": a blank shelf or a template, standard or smart, and the origin a play-together
// template asks for; the pick opens the editor on a new draft.
import {
  ShButton,
  ShButtonSet,
  ShCollapsible,
  ShModal,
  ShPillTabs,
  ShTile,
  ShTileGrid,
  ShToggleRow,
} from "@shelveslabs/ui";
import { useState } from "react";
import {
  blankShelfDraft,
  offeredSmartTemplates,
  offeredTemplates,
  SMART_CATEGORIES,
  type ShelfTemplate,
  shelfDraftOf,
  smartDraftOf,
  sourceForOrigin,
  TEMPLATE_CATEGORIES,
  type TemplateOrigin,
} from "../../editor/templates";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import { openEditor } from "./editor";
import { RECIPE_ICONS, TEMPLATE_ICONS } from "./template-icons";
import { SparkleIcon } from "../icons";
import { useCreationSuggestions } from "../pages/suggestions";

type Doc = Record<string, unknown>;
type Kind = "standard" | "smart";

/** Opens "Add shelf" on the standard templates, or on the smart ones. */
export function openCreate(screen: Screen, kind: Kind = "standard"): void {
  screen.open((close) => <CreateDialog initial={kind} close={close} />);
}

const random = (screen: Screen) => screen.facade.ports.environment?.random ?? Math.random;

function openTemplate(screen: Screen, tpl: ShelfTemplate, source: Doc) {
  const t = screen.texts.current();
  openEditor(screen, shelfDraftOf(t(tpl.title), source, random(screen), tpl.sort), {
    kind: "shelf",
    mode: "create",
  });
}

const ORIGIN_TEXT: Readonly<Record<TemplateOrigin, string>> = {
  library: "template_origin_library",
  store: "template_origin_store",
  both: "template_origin_both",
};

function OriginDialog(p: {
  online: boolean;
  onPick: (origin: TemplateOrigin, borrowed: boolean) => void;
  close: () => void;
}) {
  const t = useTexts();
  const [borrowed, setBorrowed] = useState(false);
  const origins: TemplateOrigin[] = p.online ? ["library", "store", "both"] : ["library"];
  const pick = (origin: TemplateOrigin) => {
    p.close();
    p.onPick(origin, origin !== "store" && borrowed);
  };
  return (
    <ShModal
      title={t("template_origin_title")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButton shape="wide" onActivate={p.close}>
          {t("close")}
        </ShButton>
      }
    >
      <ShToggleRow
        label={t("template_origin_borrowed")}
        description={p.online ? t("template_origin_borrowed_desc") : undefined}
        checked={borrowed}
        onChange={setBorrowed}
      />
      <ShButtonSet fill>
        {origins.map((origin) => (
          <ShButton key={origin} okLabel={t(ORIGIN_TEXT[origin])} onActivate={() => pick(origin)}>
            {t(ORIGIN_TEXT[origin])}
          </ShButton>
        ))}
      </ShButtonSet>
      {p.online ? <div className="ds-editor-hint">{t("template_origin_store_hint")}</div> : null}
    </ShModal>
  );
}

function SuggestedTitle() {
  const t = useTexts();
  return (
    <span className="ds-assistant-group">
      <SparkleIcon size={12} />
      {t("settings_statistics_suggestions")}
    </span>
  );
}

function Templates({ close }: { close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const doc = (useReading(screen.facade.document) ?? {}) as Doc;
  const online = doc.onlineFeaturesEnabled === true;
  const all = offeredTemplates(online);
  const pick = (tpl: ShelfTemplate) => {
    close();
    if (!tpl.chooseOrigin) return openTemplate(screen, tpl, tpl.source);
    screen.open((closeOrigin) => (
      <OriginDialog
        online={online}
        close={closeOrigin}
        onPick={(origin, borrowed) =>
          openTemplate(screen, tpl, sourceForOrigin(tpl, origin, borrowed))
        }
      />
    ));
  };
  const blank = () => {
    close();
    openEditor(screen, blankShelfDraft(t("new_shelf"), random(screen)), {
      kind: "shelf",
      mode: "create",
    });
  };
  const suggested = useCreationSuggestions(false).flatMap((s) => {
    const tpl = s.templateId ? all.find((x) => x.id === s.templateId) : undefined;
    return tpl ? [tpl] : [];
  });
  return (
    <div className="ds-templates">
      <ShTile title={t("template_blank")} icon={TEMPLATE_ICONS.blank} onActivate={blank} />
      {suggested.length ? (
        <ShCollapsible title={<SuggestedTitle />} defaultOpen>
          <ShTileGrid minWidth={150}>
            {suggested.map((tpl) => (
              <ShTile
                key={`sg-${tpl.id}`}
                title={t(tpl.title)}
                icon={TEMPLATE_ICONS[tpl.id]}
                onActivate={() => pick(tpl)}
              />
            ))}
          </ShTileGrid>
        </ShCollapsible>
      ) : null}
      {TEMPLATE_CATEGORIES.map((category) => {
        const items = all.filter((tpl) => tpl.category === category);
        if (items.length === 0) return null;
        return (
          <ShCollapsible key={category} title={t(`template_category_${category}`)} defaultOpen>
            <ShTileGrid minWidth={150}>
              {items.map((tpl) => (
                <ShTile
                  key={tpl.id}
                  title={t(tpl.title)}
                  icon={TEMPLATE_ICONS[tpl.id]}
                  onActivate={() => pick(tpl)}
                />
              ))}
            </ShTileGrid>
          </ShCollapsible>
        );
      })}
    </div>
  );
}

function SmartTemplates({ close }: { close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const doc = (useReading(screen.facade.document) ?? {}) as Doc;
  const all = offeredSmartTemplates(doc.onlineFeaturesEnabled === true);
  const open = (recipe: string) => {
    close();
    openEditor(screen, smartDraftOf(recipe, t(`smart_template_${recipe}`), random(screen)), {
      kind: "smart",
      mode: "create",
    });
  };
  const suggested = useCreationSuggestions(true).flatMap((s) => {
    const tpl = s.smartMode ? all.find((x) => x.recipe === s.smartMode) : undefined;
    return tpl ? [tpl] : [];
  });
  return (
    <div className="ds-templates">
      <ShTile
        title={t("smart_template_custom")}
        icon={TEMPLATE_ICONS.blank}
        onActivate={() => open("custom")}
      />
      {suggested.length ? (
        <ShCollapsible title={<SuggestedTitle />} defaultOpen>
          <ShTileGrid minWidth={150}>
            {suggested.map((tpl) => (
              <ShTile
                key={`sg-${tpl.recipe}`}
                title={t(`smart_template_${tpl.recipe}`)}
                icon={RECIPE_ICONS[tpl.recipe]}
                onActivate={() => open(tpl.recipe)}
              />
            ))}
          </ShTileGrid>
        </ShCollapsible>
      ) : null}
      {SMART_CATEGORIES.map((category) => {
        const items = all.filter((tpl) => tpl.category === category);
        if (items.length === 0) return null;
        return (
          <ShCollapsible key={category} title={t(`smart_category_${category}`)} defaultOpen>
            <ShTileGrid minWidth={150}>
              {items.map((tpl) => (
                <ShTile
                  key={tpl.recipe}
                  title={t(`smart_template_${tpl.recipe}`)}
                  icon={RECIPE_ICONS[tpl.recipe]}
                  onActivate={() => open(tpl.recipe)}
                />
              ))}
            </ShTileGrid>
          </ShCollapsible>
        );
      })}
    </div>
  );
}

function CreateDialog({ initial, close }: { initial: Kind; close: () => void }) {
  const t = useTexts();
  const [kind, setKind] = useState<Kind>(initial);
  return (
    <ShModal
      title={t("create_shelf_modal_title")}
      onCancel={close}
      closeModal={close}
      actions={
        <ShButton shape="wide" onActivate={close}>
          {t("close")}
        </ShButton>
      }
    >
      <ShPillTabs
        tabs={[
          { id: "standard", label: t("create_shelf_tab_standard") },
          { id: "smart", label: t("create_shelf_tab_smart") },
        ]}
        active={kind}
        onChange={(id) => setKind(id as Kind)}
        bumperMarks
      />
      {kind === "standard" ? <Templates close={close} /> : <SmartTemplates close={close} />}
    </ShModal>
  );
}
