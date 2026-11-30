// The entry the screens come from, and the only one that loads React and the UI library: the facade
// over one activation, the screens an edition hands the start, and their types.
export { type Presentation, presentation, type Reading } from "./facade";
export type { HomeRow } from "../visibility/home";
export type { SmartEntry } from "../visibility/visibility";
export type {
  CoreBindings,
  CoreFeatures,
  CoreNotice,
  CoreStart,
  MountFailures,
  Screens,
} from "../start";
export type { Result, ResultState } from "@shelveslabs/resolver";
export { TAB_ICON_MARKUP } from "./icons";
export type { DraftFields, PanelPlaces, PlaceRows } from "./panel/rows";
export { type ScreensOptions, screens } from "./screens";
export {
  type Catalog,
  type CatalogLoader,
  LANGUAGES,
  languageOf,
  type Translate,
  translator,
} from "./texts";
