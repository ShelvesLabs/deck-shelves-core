// The Privacy and history section of the Data & Backup tab: the history switch, the records whose
// account nothing proves, the other plugins allowed to keep summaries, and the removals.
import { ShButton, ShButtonSet, ShSection, ShToggleRow } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { History } from "../../history/history";
import { confirmAction } from "../dialogs";
import { TrashIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { Hint, openSettings, PrefToggle } from "./page";

/** What the history answers, read again each time it changes. */
function useHistoryValue<T>(load: (history: History) => Promise<T>): T | undefined {
  const { facade } = useScreen();
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let alive = true;
    const read = () => void load(facade.history).then((next) => alive && setValue(next));
    read();
    const stop = facade.history.subscribe(read);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return value;
}

function confirmRemoval(screen: Screen, body: string, remove: () => Promise<boolean>) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("history_remove_title"),
    body,
    okText: t("history_remove"),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: () =>
      void remove().then((ok) =>
        ok
          ? toast(screen, "success", t("history_removed"))
          : toast(screen, "error", t("history_remove_failed")),
      ),
  });
}

function Unassigned() {
  const screen = useScreen();
  const t = useTexts();
  const pending = useHistoryValue((history) => history.unassigned.pending());
  if (!pending) return null;
  const { unassigned } = screen.facade.history;
  const join = () =>
    confirmAction(screen, {
      title: t("history_unassigned_title"),
      body: t("history_unassigned_confirm"),
      okText: t("history_unassigned_join"),
      cancelText: t("cancel"),
      onConfirm: () => void unassigned.join(),
    });
  return (
    <>
      <Hint>
        <strong>{t("history_unassigned_title")}</strong> {t("history_unassigned_desc")}
      </Hint>
      <ShButtonSet>
        <ShButton onActivate={join}>{t("history_unassigned_join")}</ShButton>
        <ShButton onActivate={() => void unassigned.decline()}>
          {t("history_unassigned_decline")}
        </ShButton>
      </ShButtonSet>
    </>
  );
}

/** On the Statistics tab while the earlier records are pending the choice: they are not counted, and
 *  the way to the choice. */
export function EarlierHistoryHint() {
  const screen = useScreen();
  const t = useTexts();
  const pending = useHistoryValue((history) => history.unassigned.pending());
  if (!pending) return null;
  return (
    <>
      <Hint>
        <strong>{t("history_unassigned_title")}</strong> {t("settings_statistics_earlier_pending")}
      </Hint>
      <ShButtonSet>
        <ShButton onActivate={() => openSettings(screen, "backup")}>
          {t("settings_statistics_earlier_open")}
        </ShButton>
      </ShButtonSet>
    </>
  );
}

function Providers() {
  const { facade } = useScreen();
  const t = useTexts();
  const allowed = useHistoryValue((history) => history.providers.allowed());
  const listed = facade.history.providers.list();
  if (!allowed || listed.length === 0) return null;
  return (
    <>
      <Hint>{t("history_providers_desc")}</Hint>
      {listed.map((provider) => (
        <ShToggleRow
          key={provider.id}
          label={provider.name}
          checked={allowed.includes(provider.id)}
          onChange={(next) => void facade.history.providers.allow(provider.id, next)}
        />
      ))}
    </>
  );
}

function Removals() {
  const screen = useScreen();
  const t = useTexts();
  const years = useHistoryValue((history) => history.years()) ?? [];
  const { history } = screen.facade;
  return (
    <ShButtonSet>
      {years.map((year) => (
        <ShButton
          key={year}
          icon={<TrashIcon size={12} />}
          onActivate={() =>
            confirmRemoval(screen, t("history_remove_year_confirm", { year }), () =>
              history.removeYear(year),
            )
          }
        >
          {t("history_remove_year", { year })}
        </ShButton>
      ))}
      <ShButton
        icon={<TrashIcon size={12} />}
        onActivate={() =>
          confirmRemoval(screen, t("history_remove_all_confirm"), () => history.removeAll())
        }
      >
        {t("history_remove_all")}
      </ShButton>
      <ShButton
        icon={<TrashIcon size={12} />}
        onActivate={() =>
          confirmRemoval(screen, t("history_remove_archive_confirm"), () => history.removeArchive())
        }
      >
        {t("history_remove_archive")}
      </ShButton>
    </ShButtonSet>
  );
}

export function HistorySection() {
  const t = useTexts();
  const place = useHistoryValue((history) => history.place());
  return (
    <ShSection variant="page" title={t("history_privacy_title")} note={t("history_retention")}>
      <PrefToggle
        field="historyEnabled"
        label={t("history_enabled_label")}
        description={t("history_enabled_desc")}
        absent
      />
      {place === "storage" ? <Hint>{t("history_storage_cap")}</Hint> : null}
      <Unassigned />
      <Providers />
      <Removals />
    </ShSection>
  );
}
