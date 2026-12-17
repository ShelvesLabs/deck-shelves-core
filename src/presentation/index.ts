// The entry the screens come from, and the only one that loads React and the UI library: the facade
// over one activation, the screens an edition hands the start, the languages and the lookup, the
// texts an edition's rows read inside a screen, the plugin's icon as markup, and the Tab sections
// port an edition binds over the client's own tabs.
export { type ClientTabSections, tabSectionsOver } from "./native/client-tabs";
export { type Presentation, presentation, type Reading } from "./facade";
export { TAB_ICON_MARKUP } from "./icons";
export type { DraftFields, PanelPlaces, PlaceQuestion, PlaceRows } from "./panel/rows";
export { useTexts } from "./screen-context";
export { type ScreensOptions, screens } from "./screens";
export { type Catalog, LANGUAGES, languageOf, type Translate, translator } from "./texts";
