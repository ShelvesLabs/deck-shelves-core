// The two full pages registered through the Pages port, each drawn in its own surface.
import type { PagesPort } from "../../ports";
import { type Screen, Surface } from "../screen";
import { DocsPage } from "./docs";
import { DOCS_PATH, SETTINGS_PATH } from "./page";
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
  ];
  return () => {
    for (const stop of stops.reverse()) stop();
  };
}
