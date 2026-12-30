// What this Deck Shelves does with each kind of descriptor and with the optional parts it reads.
import type { PublicCapabilities } from "@deck-shelves/api";
import { OFFICIAL_SEMANTICS } from "../rewind/edition";

const PROVIDERS: PublicCapabilities["providers"] = {
  shelfSource: "used",
  smartShelfSource: "used",
  contextAwareShelfSource: "used",
  savedFilter: "used",
  orderProvider: "used",
  dataProvider: "used",
  historyProvider: "used",
  importType: "used",
  exportHandler: "used",
  importHandler: "used",
  searchProvider: "used",
  sideMenuProvider: "used",
  statisticsProvider: "used",
  contextProvider: "listed",
  widgetProvider: "listed",
  shelfRenderer: "listed",
  recommendationProvider: "used",
  badgeProvider: "used",
};

const FEATURES: PublicCapabilities["features"] = {
  statisticsChanges: true,
  shelfExplanations: true,
  filterOptions: true,
  widgetData: false,
  recommendationProvenance: true,
};

/** A fresh copy each time, so a plugin that changes it changes nothing here. */
export const capabilitiesOf = (contractVersion: string): PublicCapabilities => ({
  contractVersion,
  providers: { ...PROVIDERS },
  features: { ...FEATURES },
  semantics: [...OFFICIAL_SEMANTICS],
});
