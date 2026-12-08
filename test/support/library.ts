// A Library port over plain records, and the reference world as the place would list it.
import {
  type FakeLibrary,
  fakeLibrary,
  placeApp as placeWorldApp,
  referenceLibrary,
  referenceSources,
  type WorldApp,
} from "../../src/reference";
import { deviceRecords, library as world } from "./snapshot";

export { type FakeLibrary, fakeLibrary };

/** The world's app as the place lists it. */
export const placeApp = (a: WorldApp) => placeWorldApp(a, world());

/** The reference world's library, collections, tab store and friends. */
export const worldLibrary = (): FakeLibrary => referenceLibrary(world());

/** The world's game lists, prices and tags, as the core's features would give them. */
export const worldSources = () => referenceSources(deviceRecords());
