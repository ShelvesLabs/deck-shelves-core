// The Integrations tab: every registration of the public registry by group, the core's own marked
// built in, each with the switch `integrationsEnabled` keeps.
import { ShTag, ShToggleRow } from "@shelveslabs/ui";
import { useEffect, useReducer, useSyncExternalStore } from "react";
import { BUILT_IN_LISTS, SORT_KEYS } from "../../editor/choices";
import { TYPE_TEXTS } from "../../editor/conditions";
import { CORE } from "../../registry/official";
import type { Descriptor, Kind } from "../../registry/registry";
import type { Presentation } from "../facade";
import { WHY_DEFAULTS, type WhyPlace } from "../recommendation-why";
import { PuzzleIcon, SparkleIcon } from "../icons";
import { useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { PageSection, PrefToggle, useDoc } from "./page";

interface Named extends Descriptor {
  readonly displayName?: string;
  readonly label?: string;
  readonly version?: string | number;
  readonly category?: string;
  readonly target?: string;
  readonly priority?: number;
  readonly aliases?: readonly { readonly filterType?: string; readonly sortKey?: string }[];
}

export interface IntegrationEntry {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly meta?: string;
}

export interface IntegrationGroup {
  readonly id: string;
  readonly title: string;
  readonly entries: readonly IntegrationEntry[];
}

const LIST_TEXTS = new Map(
  BUILT_IN_LISTS.map((c) => [c.id, "text" in c.label ? c.label.text : ""]),
);
const SORT_TEXTS = new Map(SORT_KEYS.map((k) => [k.id, "text" in k.label ? k.label.text : ""]));

// The first of the registry text, the core's own text and the registration's names that is there.
function nameOf(t: Translate, d: Named, own?: string): string {
  const named = (key: string | undefined) => (key && t(key) !== key ? t(key) : undefined);
  return named(`integration_${d.id}`) ?? named(own) ?? (d.displayName || d.label || d.id);
}

const versioned = (d: Named) => (d.version !== undefined ? `v${d.version}` : undefined);

/** The groups 3.4.2 lists, in its order; a group without entries is left out. */
export function integrationGroups(facade: Presentation, t: Translate): IntegrationGroup[] {
  const { registrations } = facade;
  const owned = (kind: Kind, id: string) => registrations.find(kind, id)?.owner === CORE;
  const of = (kind: Kind) => registrations.list<Named>(kind);
  const plain = (kind: Kind, meta: (d: Named) => string | undefined = versioned) =>
    of(kind).map((d) => ({ id: d.id, name: nameOf(t, d), builtIn: false, meta: meta(d) }));
  const providers = of("dataProvider").map((p) => ({ p, own: owned("dataProvider", p.id) }));
  type Texts = ReadonlyMap<string, string | undefined>;
  // One of the core's own that no screen names yet is not offered anywhere either.
  const offered = (id: string | undefined, own: boolean, texts: Texts): id is string =>
    id !== undefined && (!own || texts.has(id));
  const aliasEntry = (id: string, own: boolean, texts: Texts) => ({
    id,
    name: nameOf(t, { id }, own ? texts.get(id) : undefined),
    builtIn: own,
  });
  const aliases = (
    field: "filterType" | "sortKey",
    texts: ReadonlyMap<string, string | undefined>,
  ) =>
    providers.flatMap(({ p, own }) =>
      (p.aliases ?? []).flatMap((a) => {
        const id = a[field];
        return offered(id, own, texts) ? [aliasEntry(id, own, texts)] : [];
      }),
    );
  const groups: [string, IntegrationEntry[]][] = [
    [
      "settings_integration_sources",
      [...of("source"), ...of("contextSource")].map((d) => {
        const own = owned("source", d.id) || owned("contextSource", d.id);
        return {
          id: d.id,
          name: nameOf(t, d, own ? LIST_TEXTS.get(d.id) : undefined),
          builtIn: own,
          meta: versioned(d),
        };
      }),
    ],
    [
      "settings_integration_smart",
      of("smartSource").map((d) => {
        const own = owned("smartSource", d.id);
        const name = nameOf(t, d, own ? `smart_template_${d.id}` : undefined);
        return { id: d.id, name, builtIn: own, meta: d.category };
      }),
    ],
    ["settings_integration_filters", aliases("filterType", new Map(Object.entries(TYPE_TEXTS)))],
    [
      "settings_integration_sorts",
      [
        ...of("orderProvider").map((d) => ({ id: d.id, name: nameOf(t, d), builtIn: false })),
        ...aliases("sortKey", SORT_TEXTS),
      ],
    ],
    [
      "settings_integration_imports",
      plain("importType", (d) =>
        t(
          d.target === "smart_shelves"
            ? "settings_integration_target_smart"
            : "settings_integration_target_shelves",
        ),
      ),
    ],
    [
      "settings_integration_search",
      of("searchProvider").map((d) => ({
        id: d.id,
        name: nameOf(t, d),
        builtIn: owned("searchProvider", d.id),
        meta:
          typeof d.priority === "number"
            ? t("settings_integration_priority", { n: d.priority })
            : undefined,
      })),
    ],
    ["settings_integration_side_menus", plain("sideMenuProvider")],
    ["settings_integration_contexts", plain("contextProvider")],
    ["settings_integration_widgets", plain("widgetProvider")],
    ["settings_integration_renderers", plain("shelfRenderer")],
    [
      "settings_integration_statistics",
      plain(
        "statisticsProvider",
        (d) => [versioned(d), d.category].filter(Boolean).join(" · ") || undefined,
      ),
    ],
    [
      "settings_integration_recommendations",
      plain(
        "recommendationProvider",
        (d) => [versioned(d), d.category].filter(Boolean).join(" · ") || undefined,
      ),
    ],
  ];
  return groups
    .filter(([, entries]) => entries.length > 0)
    .map(([title, entries]) => ({ id: title, title: t(title), entries }));
}

/** Draws again as registrations come and go. */
export function useRegistrations(facade: Presentation): number {
  return useSyncExternalStore(
    (listener) => facade.registrations.subscribe(() => listener()),
    () =>
      facade.registrations.list("dataProvider").length + facade.registrations.list("source").length,
  );
}

/** Draws again whenever a plugin registers or drops anything, as one that comes after the screen
 *  drew. */
export function useRegistrationChanges(facade: Presentation): void {
  const [, heard] = useReducer((n: number) => n + 1, 0);
  useEffect(() => facade.registrations.subscribe(heard), [facade]);
}

export function IntegrationsTab() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc();
  useRegistrations(facade);
  const groups = integrationGroups(facade, t);
  if (!doc) return null;
  if (groups.length === 0)
    return <div className="ds-page-empty">{t("settings_empty_integrations")}</div>;
  const enabled = (doc.integrationsEnabled ?? {}) as Record<string, boolean>;
  const builtIn = t("settings_integration_builtin");
  return (
    <>
      {groups.map((group, i) => (
        <PageSection
          key={group.id}
          id={`integ-${group.title}`}
          title={group.title}
          count={group.entries.length}
          icon={<PuzzleIcon size={14} />}
          initialOpen={i === 0}
        >
          {group.entries.map((entry) => (
            <ShToggleRow
              key={entry.id}
              label={
                <span className="ds-integration-name">
                  <span>{entry.name}</span>
                  {entry.builtIn ? <ShTag tone="ok" label={builtIn} /> : null}
                </span>
              }
              description={[entry.id, entry.meta].filter(Boolean).join(" · ")}
              checked={enabled[entry.id] !== false}
              onChange={(on) => void facade.preferences.setIntegration(entry.id, on)}
            />
          ))}
        </PageSection>
      ))}
      <RecommendationWhy />
    </>
  );
}

const WHY_PLACES: readonly (readonly [WhyPlace, string])[] = [
  ["recommendationWhyOnCard", "recommendation_why_on_card"],
  ["recommendationWhyInMenu", "recommendation_why_in_menu"],
  ["recommendationWhyInHero", "recommendation_why_in_hero"],
];

// Where the Recommended source says why a game is there.
function RecommendationWhy() {
  const t = useTexts();
  return (
    <PageSection
      id="integ-recommendations"
      title={t("section_recommendations")}
      icon={<SparkleIcon size={14} />}
      initialOpen={false}
    >
      {WHY_PLACES.map(([field, label]) => (
        <PrefToggle
          key={field}
          field={field}
          label={t(label)}
          description={t(`${label}_desc`)}
          absent={WHY_DEFAULTS[field]}
        />
      ))}
    </PageSection>
  );
}
