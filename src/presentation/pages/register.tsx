// The full pages registered through the Pages port, each drawn in its own surface: the settings,
// the documentation and the recap.
import type { PagesPort } from "../../ports";
import { type Screen, Surface } from "../screen";
import { DocsPage } from "./docs";
import { RewindPage } from "../rewind/page";
import { DOCS_PATH, REWIND_PATH, SETTINGS_PATH } from "./page";
import { SettingsPage } from "./settings";

export function registerPages(pages: PagesPort, screen: Screen): () => void {
  const stops = [
    pages.register(SETTINGS_PATH, () => (
      <Surface screen={screen} surface="page" dialogs>
        <SettingsPage initial={screen.edition.pages?.takeTab()} />
      </Surface>
    )),
    pages.register(DOCS_PATH, () => (
      <Surface screen={screen} surface="page" dialogs>
        <DocsPage />
      </Surface>
    )),
    pages.register(REWIND_PATH, () => (
      <Surface screen={screen} surface="page" dialogs>
        <RewindPage year={screen.edition.pages?.takeYear()} />
      </Surface>
    )),
  ];
  return () => {
    for (const stop of stops.reverse()) stop();
  };
}
