// What the `game` provider reads of the online feature: the price, catalog, name, store details
// and languages records.
import type { GameSources } from "../providers/game";
import type { Online } from "./online";

type OnlineSources = Pick<
  GameSources,
  | "prices"
  | "pricesKnown"
  | "catalog"
  | "outsideName"
  | "storeScores"
  | "availableByStore"
  | "ready"
  | "onlineChanges"
  | "languageLists"
>;

export function gameOnline(online: Online | undefined, now: () => number): OnlineSources {
  if (!online) return {};
  return {
    // The record keeps cents; the fields are whole units.
    prices(id) {
      const entry = online.prices.entry(id);
      if (!entry || entry.unpriced) return undefined;
      return {
        price: entry.price / 100,
        originalPrice: entry.originalPrice / 100,
        discount: entry.discount,
      };
    },
    pricesKnown: () => online.prices.record.holdsAny(),
    catalog: (id) => online.catalog.entry(id),
    outsideName: (id) => online.names.get(id, now(), true),
    storeScores: (app) => online.scores(app),
    availableByStore: (app) => online.availableHere(app),
    ready: (fields) => online.ready(fields),
    onlineChanges: (listener) => online.subscribe(listener),
    languageLists: (id) => online.languages.lists(id),
  };
}
