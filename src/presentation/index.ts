// The entry the screens come from, and the only one that loads React and the UI library: the facade
// over one activation, the screens an edition hands the start, the languages and the lookup, and the
// plugin's icon as markup.
export { type Presentation, presentation, type Reading } from "./facade";
export { TAB_ICON_MARKUP } from "./icons";
export type { DraftFields, PanelPlaces, PlaceRows } from "./panel/rows";
export { type ScreensOptions, screens } from "./screens";
export { type Catalog, LANGUAGES, languageOf, type Translate, translator } from "./texts";
