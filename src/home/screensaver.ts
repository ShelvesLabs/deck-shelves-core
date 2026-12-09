// The screensaver's pool, its timing fields, and the client's idle timeouts it turns off while it
// is on: saved in the document first, and always written back.
import type { ClientSettingsPort, Screenshot } from "../ports";

type Doc = Record<string, unknown>;

// Each shelf can reach its own limit, with a ceiling for memory.
const PER_SHELF = 50;
const MOST = 300;
const MOST_SHOTS = 30;
const STORE_SHOTS_A_GAME = 2;
const BACKUP_TRIES = 5;
const BACKUP_WAIT_MS = 200;

export type Slide =
  | { readonly kind: "app"; readonly appId: number }
  | { readonly kind: "screenshot"; readonly appId: number; readonly address: string };

const positive = (value: unknown, fallback: number) =>
  typeof value === "number" && value > 0 ? value : fallback;

/** The screensaver runs while the plugin and its switch are on. */
export const screensaverOn = (doc: Doc | undefined) =>
  doc?.enabled === true && doc.screensaverShelvesEnabled === true;
export const startAfterSeconds = (doc: Doc) => positive(doc.screensaverStartAfterSeconds, 60);
export const dwellSeconds = (doc: Doc) => positive(doc.screensaverDwellSeconds, 8);

/** The lists taken in turn, `perList` from each at a time, each id once, up to `most`, so an early
 *  shelf cannot fill the pool alone. */
export function inTurns(lists: readonly (readonly number[])[], perList: number, most: number) {
  const seen = new Set<number>();
  const out: number[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let from = 0; from < longest && out.length < most; from += perList)
    for (const list of lists) {
      if (out.length >= most) break;
      for (let i = from; i < from + perList && i < list.length && out.length < most; i++) {
        const id = list[i] as number;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(id);
      }
    }
  return out;
}

export interface PoolSources {
  readonly document: Doc;
  /** A shelf's games, resolved with its own limit; none when it fails. */
  resolve(shelf: Doc): Promise<readonly number[]>;
  /** The client's recent games. */
  readonly recent?: () => Promise<readonly number[]>;
  /** The shelf the recents row shows or would show. */
  readonly recentsShelf: () => Doc | undefined;
  readonly screenshots?: () => Promise<readonly Screenshot[]>;
  /** The store's screenshots of the games named; none while the online features are off. */
  readonly storeScreenshots?: (
    appIds: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly string[]>>;
  /** Of the games named, those the client's own screensaver settings allow screenshots of. */
  readonly screenshotsAllowed?: (appIds: readonly number[]) => readonly number[];
}

// Two of each allowed game's store screenshots, in the pool's order, up to the ceiling.
async function storeSlides(s: PoolSources, appIds: readonly number[]): Promise<Slide[]> {
  if (s.document.screensaverOnlineScreenshotsEnabled !== true || !s.storeScreenshots) return [];
  const allowed = s.screenshotsAllowed?.(appIds) ?? appIds;
  if (allowed.length === 0) return [];
  const byGame = await s.storeScreenshots(allowed).catch(() => new Map<number, string[]>());
  return allowed
    .flatMap((appId) =>
      (byGame.get(appId) ?? [])
        .slice(0, STORE_SHOTS_A_GAME)
        .map((address): Slide => ({ kind: "screenshot", appId, address })),
    )
    .slice(0, MOST_SHOTS);
}

export async function screensaverPool(s: PoolSources): Promise<Slide[]> {
  const doc = s.document;
  const shelves = ((doc.shelves ?? []) as Doc[]).filter(
    (shelf) => shelf?.enabled !== false && shelf?.hidden !== true,
  );
  const lists: (readonly number[])[] = [];
  for (const shelf of shelves) lists.push(await s.resolve(shelf).catch(() => []));
  const most = Math.min(PER_SHELF * Math.max(1, shelves.length), MOST);
  const fromShelves = inTurns(lists, positive(doc.screensaverShelfBatchSize, 5), most);
  let recents: readonly number[] = [];
  if (doc.hideRecents !== true) recents = (await s.recent?.().catch(() => [])) ?? [];
  else {
    const shelf = s.recentsShelf();
    if (shelf) recents = await s.resolve(shelf).catch(() => []);
  }
  const seen = new Set<number>();
  const slides: Slide[] = [];
  for (const appId of [...fromShelves, ...recents]) {
    if (seen.has(appId)) continue;
    seen.add(appId);
    slides.push({ kind: "app", appId });
  }
  if (doc.screensaverShelvesIncludeScreenshots === true && s.screenshots) {
    const shots = await s.screenshots().catch(() => []);
    for (const shot of shots.slice(0, MOST_SHOTS))
      slides.push({ kind: "screenshot", appId: shot.appId, address: shot.address });
  }
  slides.push(...(await storeSlides(s, [...seen])));
  return slides;
}

export interface IdleTimeoutsOptions {
  readonly port: ClientSettingsPort;
  readonly document: {
    current(): Doc | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** Saves these fields over the document. */
  readonly save: (fields: Readonly<Record<string, number | null>>) => Promise<unknown>;
  readonly wait: (ms: number) => Promise<void>;
  /** While it holds, as Safe Mode does, the client's own timeouts stay. */
  readonly held?: { current(): boolean; subscribe(listener: () => void): () => void };
}

const AC = "screensaverIdleBackupAcSec";
const BATTERY = "screensaverIdleBackupBatterySec";

/** Turns the client's idle timeouts off while the screensaver is on; the answer gives them back. */
export function takeIdleTimeouts(o: IdleTimeoutsOptions): () => void {
  // A save replaces the whole document, so it tries again against the newest and reads it back.
  async function saved(fields: Record<string, number | null>): Promise<boolean> {
    for (let i = 0; i < BACKUP_TRIES; i++) {
      if (!o.document.current()) return false;
      await o.save(fields).catch(() => false);
      await o.wait(BACKUP_WAIT_MS);
      const after = o.document.current();
      if (after && Object.entries(fields).every(([k, v]) => (after[k] ?? null) === v)) return true;
    }
    return false;
  }

  async function take() {
    const doc = o.document.current() ?? {};
    if (doc[AC] == null || doc[BATTERY] == null) {
      const now = await o.port.readIdle().catch(() => ({}) as Record<string, undefined>);
      const { onPower, onBattery } = now as { onPower?: number; onBattery?: number };
      if (onPower === undefined || onBattery === undefined) return;
      // Never off without a way back to it.
      if (!(await saved({ [AC]: onPower, [BATTERY]: onBattery }))) return;
    }
    await o.port.writeIdle({ onPower: 0, onBattery: 0 }).catch(() => {});
  }

  async function giveBack() {
    const doc = o.document.current() ?? {};
    const onPower = doc[AC];
    const onBattery = doc[BATTERY];
    if (typeof onPower !== "number" || typeof onBattery !== "number") return;
    await o.port.writeIdle({ onPower, onBattery }).catch(() => {});
    await saved({ [AC]: null, [BATTERY]: null });
  }

  const wanted = () => screensaverOn(o.document.current()) && o.held?.current() !== true;
  let on = wanted();
  if (on) void take();
  const follow = () => {
    const now = wanted();
    if (now && !on) void take();
    else if (!now && on) void giveBack();
    on = now;
  };
  const stops = [o.document.subscribe(follow), ...(o.held ? [o.held.subscribe(follow)] : [])];
  return () => {
    for (const stop of stops) stop();
    if (on) void giveBack();
  };
}
